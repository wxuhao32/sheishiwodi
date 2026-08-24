/**
 * WebRTC 单连接封装（WebRTCManager）—— 一条到指定玩家的音频连接。
 *
 * 设计要点（麦克风开关零重协商）：
 * - 每条连接固定一个 sendrecv 音频 transceiver，本地未开麦时 track 为 null
 *   （不发任何 RTP）；开/关麦仅 replaceTrack，不触发 SDP 重协商
 * - Offer 方由确定性规则决定（数字 id 较小者），杜绝双方同时发 offer 的 glare
 * - ICE Candidate 满答前先入队，setRemoteDescription 后统一 flush
 */
import { setPeerState } from "./voiceStore";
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
    this.pc.ontrack = (e) => {
      if (!this.closed && e.streams[0]) this.cb.onTrack(e.streams[0]);
    };
    this.pc.onconnectionstatechange = () => {
      if (this.closed) return;
      const st = this.pc.connectionState;
      setPeerState(peerId, st === "connected" ? "connected" : st === "failed" ? "failed" : "connecting");
      if (st === "failed") this.cb.onFailed();
    };
    setPeerState(peerId, "connecting");
  }

  /** 作为发起方（数字 id 较小）：建 transceiver → offer */
  async startAsOfferer(localTrack: MediaStreamTrack | null): Promise<void> {
    if (this.closed) return;
    const transceiver = this.pc.addTransceiver("audio", { direction: "sendrecv" });
    await transceiver.sender.replaceTrack(localTrack);
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    sendVoiceSignal(this.peerId, { kind: "offer", sdp: offer.sdp ?? "" });
  }

  /** 收到远端 offer：应答（同时适用于重连后的 re-offer） */
  async handleOffer(sdp: string, localTrack: MediaStreamTrack | null): Promise<void> {
    if (this.closed) return;
    await this.pc.setRemoteDescription({ type: "offer", sdp });
    // 远端 offer 已在本端创建对应 transceiver；把本地音轨挂上（未开麦时为 null）
    const audio = this.pc.getTransceivers().find((t) => t.receiver.track?.kind === "audio");
    if (audio) await audio.sender.replaceTrack(localTrack);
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

  /** 开/关麦：仅替换音轨，不重协商 */
  async setLocalTrack(track: MediaStreamTrack | null): Promise<void> {
    if (this.closed) return;
    const audio = this.pc.getTransceivers().find((t) => t.receiver.track?.kind === "audio");
    if (audio) await audio.sender.replaceTrack(track);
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
