/**
 * 语音连接管理（VoiceManager）—— 4 人房间 mesh 拓扑（3 条 P2P 直连/人）。
 *
 * 设计要点：
 * - 房间成员变化（online.ts 收到 room:state 后调 syncRoom）时增量建/删
 *   PeerConnection；重进房间先全量 teardown，绝不残留旧连接
 * - Offer 方由确定性规则决定（数字 id 较小者发起），杜绝双方同时发
 *   offer 的 glare 冲突
 * - 开/关麦只 replaceTrack，零 SDP 重协商；关麦真正停止采集
 * - 网络抖动：WS 断线不影响已建立的 P2P 音频；ICE failed 时由 offerer
 *   退避后自动重建（answerer 等新 offer 即可恢复）
 * - 离开房间 / 对局结束回首页 / 登出：全量释放 PeerConnection、麦克风、
 *   远端音频元素与 store 状态
 *
 * 事件入口：online.ts 是 wsManager 的订阅点，voice:signal / voice:state
 * 到达后转发给本模块；本模块不直接订阅 WebSocket。
 */
import { loadAuth } from "@/lib/net/tokens";
import type { ServerEvent } from "@/lib/net/ws";
import type { RoomState } from "@/lib/social/types";
import { VoicePeer } from "./rtcPeer";
import { sendVoiceState, type VoiceSignalData } from "./signaling";
import {
  attachRemoteStream,
  detachRemoteStream,
  getMicTrack,
  initAudioEngine,
  releaseAudio,
  startMicCapture,
  stopMicCapture,
} from "./audio";
import {
  clearLevel,
  resetVoiceStore,
  setMicError,
  setRemoteMic,
} from "./voiceStore";

const RECONNECT_BASE_MS = 2000;

function myId(): string {
  return loadAuth()?.user.id ?? "";
}

const STATS_INTERVAL_MS = 2000;

class VoiceManager {
  private peers = new Map<string, VoicePeer>();
  /** 当前房间其他玩家的 id 集合（不含自己） */
  private memberIds = new Set<string>();
  private reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private micOn = false;
  private inited = false;
  private statsTimer: ReturnType<typeof setInterval> | null = null;

  /** 初始化（应用启动时调用一次）：音频引擎 + 预热状态。 */
  init(): void {
    if (this.inited) return;
    this.inited = true;
    initAudioEngine();
  }

  /* ------------------------- 房间成员同步 ------------------------- */

  /**
   * 房间快照到达 / 离开房间时调用（幂等）。
   * room 为 null 表示不在房间：全量释放。
   */
  syncRoom(room: RoomState | null): void {
    const me = myId();
    if (!room || !me) {
      this.teardown();
      return;
    }
    this.memberIds = new Set(
      room.players.filter((p) => !p.isMe).map((p) => p.id),
    );

    // 玩家离开：立即释放其连接与音频元素
    for (const id of [...this.peers.keys()]) {
      if (!this.memberIds.has(id)) this.dropPeer(id);
    }
    // 新玩家：数字 id 小的一方发起连接（双方规则一致，无 glare）
    for (const id of this.memberIds) {
      if (this.peers.has(id) || this.reconnectTimers.has(id)) continue;
      if (Number(me) < Number(id)) {
        this.connectTo(id);
      }
      // id 更大的一方作为 answerer：收到 offer 时在 handleSignal 建连
    }
  }

  /** 全量释放：离开房间 / 登出 / 对局结束回首页。 */
  teardown(): void {
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
    for (const [id, t] of this.reconnectTimers) {
      clearTimeout(t);
      this.reconnectTimers.delete(id);
    }
    if (this.statsTimer !== null) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.memberIds.clear();
    if (this.micOn) {
      this.micOn = false;
      stopMicCapture();
      clearLevel("me");
    }
    releaseAudio();
    resetVoiceStore();
  }

  /** 启动连接统计采样（诊断用；每 2s 一轮 getStats）。 */
  private ensureStatsTimer(): void {
    if (this.statsTimer !== null) return;
    const tick = () => {
      for (const peer of this.peers.values()) {
        void peer.sampleStats();
      }
    };
    this.statsTimer = setInterval(tick, STATS_INTERVAL_MS);
  }

  /* ------------------------- 麦克风开关 ------------------------- */

  /**
   * 开/关麦克风。返回 null 表示成功；返回错误码时 UI 回滚开关状态。
   * 开麦：getUserMedia（触发系统权限弹窗）→ 挂到全部连接 → 广播状态
   * 关麦：广播状态 → 摘除音轨 → 停止采集（真正释放麦克风）
   */
  async setMic(on: boolean): Promise<string | null> {
    this.init();
    if (on === this.micOn) return null;

    if (on) {
      try {
        await startMicCapture();
      } catch {
        setMicError("无法访问麦克风，请在系统设置中允许录音权限");
        return "mic-denied";
      }
      this.micOn = true;
      setMicError(null);
      const track = getMicTrack();
      for (const peer of this.peers.values()) {
        void peer.setLocalTrack(track);
      }
      sendVoiceState(true);
      return null;
    }

    this.micOn = false;
    sendVoiceState(false);
    for (const peer of this.peers.values()) {
      void peer.setLocalTrack(null);
    }
    stopMicCapture();
    clearLevel("me");
    return null;
  }

  /* ------------------------- WS 事件入口 ------------------------- */

  /** online.ts 转发的 voice:signal（SDP / ICE）。 */
  handleSignal(msg: ServerEvent): void {
    const me = myId();
    const from = typeof msg.from === "string" ? msg.from : String(msg.from ?? "");
    const data = msg.data as VoiceSignalData | undefined;
    if (!from || !data || from === me) return;
    if (!this.memberIds.has(from)) return; // 非本房间成员：忽略

    if (data.kind === "offer") {
      let peer = this.peers.get(from);
      // 旧连接 ICE 失败/僵死后对方 re-offer：丢弃旧 peer 重建
      if (peer) {
        peer.close();
      }
      peer = this.createPeer(from);
      void peer.handleOffer(data.sdp, getMicTrack()).catch(() => {
        this.dropPeer(from);
      });
      return;
    }

    const peer = this.peers.get(from);
    if (!peer) return;
    if (data.kind === "answer") {
      void peer.handleAnswer(data.sdp).catch(() => undefined);
    } else if (data.kind === "candidate") {
      void peer.addCandidate(data.candidate);
    }
  }

  /** online.ts 转发的 voice:state（其他玩家麦克风开关，仅展示用）。 */
  handleRemoteMicState(msg: ServerEvent): void {
    const from = typeof msg.from === "string" ? msg.from : String(msg.from ?? "");
    if (!from || from === myId()) return;
    setRemoteMic(from, msg.mic === true);
  }

  /* ------------------------- 内部 ------------------------- */

  private createPeer(id: string): VoicePeer {
    const peer = new VoicePeer(id, {
      onTrack: (stream) => attachRemoteStream(id, stream),
      onFailed: () => this.scheduleReconnect(id),
    });
    this.peers.set(id, peer);
    this.ensureStatsTimer();
    return peer;
  }

  private connectTo(id: string): void {
    const peer = this.createPeer(id);
    void peer.startAsOfferer(getMicTrack()).catch(() => this.dropPeer(id));
  }

  private dropPeer(id: string): void {
    const t = this.reconnectTimers.get(id);
    if (t) {
      clearTimeout(t);
      this.reconnectTimers.delete(id);
    }
    const peer = this.peers.get(id);
    if (peer) {
      this.peers.delete(id);
      peer.close();
    }
    detachRemoteStream(id);
    clearLevel(id);
  }

  /**
   * ICE 失败恢复：仅 offerer 主动重建（answerer 收到新 offer 自动重建）。
   * 指数抖动避免双方反复对撞。
   */
  private scheduleReconnect(id: string): void {
    if (Number(myId()) >= Number(id)) return; // answerer：等待对方 re-offer
    if (this.reconnectTimers.has(id)) return;
    this.dropPeer(id);
    const delay = RECONNECT_BASE_MS + Math.floor(Math.random() * 1000);
    const t = setTimeout(() => {
      this.reconnectTimers.delete(id);
      // 玩家可能已离开房间
      if (!this.memberIds.has(id) || this.peers.has(id)) return;
      this.connectTo(id);
    }, delay);
    this.reconnectTimers.set(id, t);
  }
}

/** 全局唯一实例（跟随房间生命周期，单房间）。 */
export const voiceManager = new VoiceManager();
