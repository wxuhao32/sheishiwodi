/**
 * 信令通道（SignalingManager）—— WebRTC 信令经由既有 WebSocket 传输。
 *
 * 职责边界：WebSocket 只承载 SDP Offer/Answer、ICE Candidate、麦克风状态
 * 等轻量控制消息；实时音频流由 WebRTC P2P 直连传输，绝不走 WebSocket。
 */
import { wsManager } from "@/lib/net/ws";

/** 发给指定玩家的信令载荷 */
export type VoiceSignalData =
  | { kind: "offer"; sdp: string }
  | { kind: "answer"; sdp: string }
  | { kind: "candidate"; candidate: RTCIceCandidateInit };

export function sendVoiceSignal(to: string, data: VoiceSignalData): boolean {
  return wsManager.send({ type: "voice:signal", to, data });
}

export function sendVoiceState(mic: boolean): boolean {
  return wsManager.send({ type: "voice:state", mic });
}
