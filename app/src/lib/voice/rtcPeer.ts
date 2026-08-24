/**
 * WebRTC 单连接封装（WebRTCManager）—— 一条到指定玩家的音频连接。
 *
 * 设计要点（麦克风开关零重协商）：
 * - 每条连接固定一个 sendrecv 音频 transceiver，本地未开麦时 track 为 null
 *   （不发任何 RTP）；开/关麦仅 replaceTrack，不触发 SDP 重协商
 * - Offer 方由确定性规则决定（数字 id 较小者），杜绝双方同时发 offer 的 glare
 * - ICE Candidate 满答前先入队，setRemoteDescription 后统一 flush
 */
import { ensureSilentTrack } from "./audio";
import { setPeerState, setPeerStats } from "./voiceStore";
import { sendVoiceSignal, type VoiceSignalData } from "./signaling";

/**
 * ICE 配置（大陆网络环境优先）：
 * - Google STUN 在大陆被墙：不仅打不通，还会拖慢候选收集（等超时），移除
 * - 小米 / Cloudflare STUN：大陆可用的 UDP 打洞
 * - OpenRelay 免费 TURN（TCP 80/443/TLS）：跨运营商对称 NAT 的最终兜底，
 *   朋友局音频 ~40kbps/路，中继完全够用；直连通了 ICE 自动优先直连
 */
const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.miwifi.com:3478", "stun:stun.cloudflare.com:3478"] },
  {
    urls: [
      "turn:openrelay.metered.ca:80",
      "turn:openrelay.metered.ca:443",
      "turns:openrelay.metered.ca:443?transport=tcp",
    ],
    username: "openrelayproject",
    credential: "openrelayproject",
  },
];

export interface VoicePeerCallbacks {
  /** 远端音频流到达（由上层负责播放与音量分析） */
  onTrack: (stream: MediaStream) => void;
  /** 连接彻底失败（ICE failed）→ 上层负责按需重建 */
  onFailed: () => void;
}

export class VoicePeer {
  readonly peerId: string;
  private pc: RTCPeerConnection;
  private cb: VoicePeerCallbacks;
  /** 远端描述就绪前缓存的 ICE Candidate */
  private pendingCandidates: RTCIceCandidateInit[] = [];
  /** streams 缺失时自建的聚合流（Android WebView msid 关联差异） */
  private aggStream: MediaStream | null = null;
  /** 已绑定播放的远端流（用于重绑/兜底判重） */
  private remoteStream: MediaStream | null = null;
  /** 已挂 onunmute 重绑监听的 track（避免重复挂） */
  private trackBound = false;
  private closed = false;

  constructor(peerId: string, cb: VoicePeerCallbacks) {
    this.peerId = peerId;
    this.cb = cb;
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc.onicecandidate = (e) => {
      if (e.candidate && !this.closed) {
        sendVoiceSignal(peerId, { kind: "candidate", candidate: e.candidate.toJSON() });
      }
    };

    /*
     * 远端媒体绑定（三保险，参考 CET4Prep webrtc.js v9.132 修复）：
     * 部分 Android WebView（Unified Plan / msid 关联差异）ontrack 的
     * ev.streams 是空数组——旧代码直接丢弃远端轨 → ICE 接通但永远无声。
     * ① streams 缺失时自建聚合 MediaStream 收轨；
     * ② track 真正来数据（onunmute）时重绑+播放（覆盖流式媒体延迟到达、
     *    autoplay 被吞的场景）；
     * ③ ICE connected 时终极兜底：远端仍未绑流 → 从 getReceivers() 重建。
     */
    this.pc.ontrack = (e) => {
      if (this.closed) return;
      let stream = e.streams && e.streams[0] ? e.streams[0] : null;
      if (!stream && typeof MediaStream === "function") {
        // ① 无 msid 关联：自建聚合流（行为与对端原流等价）
        if (!this.aggStream) this.aggStream = new MediaStream();
        try {
          this.aggStream.addTrack(e.track);
        } catch {
          /* 忽略重复添加 */
        }
        stream = this.aggStream;
      }
      if (!stream) return;
      this.remoteStream = stream;
      this.bindRemote();
      // ② 轨道来数据时重绑，确保 srcObject/play 真正生效
      if (e.track && !this.trackBound) {
        this.trackBound = true;
        e.track.onunmute = () => {
          if (!this.closed) this.bindRemote();
        };
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (this.closed) return;
      const st = this.pc.connectionState;
      if (st === "connected") {
        // ③ 终极兜底：ICE 已通但远端仍未绑流 → 从 receivers 重建
        if (!this.remoteStream && typeof this.pc.getReceivers === "function") {
          const tracks = this.pc
            .getReceivers()
            .filter((r) => r.track)
            .map((r) => r.track);
          if (tracks.length && typeof MediaStream === "function") {
            const ms = new MediaStream();
            for (const t of tracks) {
              try {
                ms.addTrack(t);
              } catch {
                /* 忽略 */
              }
            }
            this.remoteStream = ms;
            this.bindRemote();
          }
        }
        setPeerState(peerId, "connected");
      } else {
        setPeerState(peerId, st === "failed" ? "failed" : "connecting");
        if (st === "failed") this.cb.onFailed();
      }
    };
    setPeerState(peerId, "connecting");
  }

  /** 绑定/重绑远端流到播放层（幂等：重复调用安全） */
  private bindRemote(): void {
    if (this.remoteStream) this.cb.onTrack(this.remoteStream);
  }

  /** 作为发起方（数字 id 较小）：建 transceiver → offer */
  async startAsOfferer(localTrack: MediaStreamTrack | null): Promise<void> {
    if (this.closed) return;
    const transceiver = this.pc.addTransceiver("audio", { direction: "sendrecv" });
    // 未开麦也挂静音占位轨：保证 offer SDP 为 sendrecv（否则 offer 会被降级 recvonly）
    await transceiver.sender.replaceTrack(localTrack ?? ensureSilentTrack());
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    sendVoiceSignal(this.peerId, { kind: "offer", sdp: offer.sdp ?? "" });
  }

  /** 收到远端 offer：应答（同时适用于重连后的 re-offer） */
  async handleOffer(sdp: string, localTrack: MediaStreamTrack | null): Promise<void> {
    if (this.closed) return;
    await this.pc.setRemoteDescription({ type: "offer", sdp });
    // 远端 offer 已在本端创建 audio transceiver；把本地音轨挂上（未开麦时挂静音占位轨）。
    const audio = this.pc.getTransceivers()[0];
    if (audio) {
      // 显式保持 sendrecv：即使现在未开麦，后续开麦 replaceTrack 即可发，无需重协商
      try {
        audio.direction = "sendrecv";
      } catch {
        /* 个别内核只读：忽略 */
      }
      if (audio.sender) {
        await audio.sender.replaceTrack(localTrack ?? ensureSilentTrack());
      }
    }
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await this.flushCandidates();
    sendVoiceSignal(this.peerId, { kind: "answer", sdp: answer.sdp ?? "" });
  }

  /** 收到远端 answer（仅发起方会收到） */
  async handleAnswer(sdp: string): Promise<void> {
    if (this.closed) return;
    if (this.pc.signalingState !== "have-local-offer") return; // 过期 answer 忽略
    await this.pc.setRemoteDescription({ type: "answer", sdp });
    await this.flushCandidates();
  }

  async addCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (this.closed) return;
    if (!this.pc.remoteDescription) {
      this.pendingCandidates.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(candidate);
    } catch {
      /* 过期/重复 candidate：忽略 */
    }
  }

  /** 远端描述就绪后，统一补投缓存的 ICE Candidate */
  private async flushCandidates(): Promise<void> {
    const list = this.pendingCandidates;
    this.pendingCandidates = [];
    for (const c of list) {
      try {
        await this.pc.addIceCandidate(c);
      } catch {
        /* 过期/重复 candidate：忽略 */
      }
    }
  }

  /** 开/关麦：仅替换音轨，不重协商（关麦挂静音占位轨，保持 SDP sendrecv） */
  async setLocalTrack(track: MediaStreamTrack | null): Promise<void> {
    if (this.closed) return;
    // 与 handleOffer 同理：不依赖 receiver.track.kind 查找
    const audio = this.pc.getTransceivers()[0];
    if (audio && audio.sender) {
      await audio.sender.replaceTrack(track ?? ensureSilentTrack());
    }
  }

  /** 采样连接统计（getStats）→ voiceStore，供 UI 诊断显示。 */
  async sampleStats(): Promise<void> {
    if (this.closed) return;
    try {
      const stats = await this.pc.getStats();
      let send = 0;
      let recv = 0;
      stats.forEach((r) => {
        if (
          r.type === "candidate-pair" &&
          (r.selected || r.nominated === true) &&
          r.state === "succeeded"
        ) {
          send = Number(r.bytesSent ?? send);
          recv = Number(r.bytesReceived ?? recv);
        }
      });
      const hasLocalTrack =
        !!this.pc.getTransceivers()[0]?.sender?.track &&
        this.pc.getTransceivers()[0]?.sender?.track?.enabled !== false;
      setPeerStats(this.peerId, { sendBytes: send, recvBytes: recv, hasLocalTrack });
    } catch {
      /* getStats 偶发异常：忽略 */
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.pc.onicecandidate = null;
      this.pc.ontrack = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
    } catch {
      /* 忽略 */
    }
  }
}
