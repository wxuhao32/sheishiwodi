/**
 * 语音状态（VoiceState）—— UI 唯一订阅点。
 *
 * 只存「展示用」状态；micOn 仍由 socialStore 持有（既有 UI 读取，
 * 最小侵入）。本 store 由 voiceManager 写入，组件只读。
 */
import { create } from "zustand";

export type PeerConnState = "connecting" | "connected" | "failed";

/** 每路连接诊断统计（getStats 采样，仅展示用） */
export interface PeerStats {
  sendBytes: number;
  recvBytes: number;
  /** 本端 sender 是否挂有可用音轨 */
  hasLocalTrack: boolean;
}

interface VoiceState {
  /** 玩家 id（含 "me"）→ 音量等级 0~10（整数，避免高频微小变化触发重渲染） */
  levels: Record<string, number>;
  /** 玩家 id → PeerConnection 状态 */
  peerStates: Record<string, PeerConnState>;
  /** 玩家 id → 连接诊断统计 */
  peerStats: Record<string, PeerStats>;
  /** 其他玩家的麦克风开关（voice:state 广播，仅展示用） */
  remoteMic: Record<string, boolean>;
  /** 麦克风错误提示（权限拒绝等；由上层自动清除） */
  micError: string | null;
}

export const useVoiceStore = create<VoiceState>(() => ({
  levels: {},
  peerStates: {},
  peerStats: {},
  remoteMic: {},
  micError: null,
}));

export function setLevel(id: string, level: number): void {
  const v = Math.max(0, Math.min(10, Math.round(level * 10)));
  const cur = useVoiceStore.getState().levels[id] ?? 0;
  if (cur !== v) {
    useVoiceStore.setState((s) => ({ levels: { ...s.levels, [id]: v } }));
  }
}

export function clearLevel(id: string): void {
  useVoiceStore.setState((s) => {
    if (!(id in s.levels)) return s;
    const next = { ...s.levels };
    delete next[id];
    return { levels: next };
  });
}

export function setPeerState(id: string, state: PeerConnState): void {
  useVoiceStore.setState((s) => ({ peerStates: { ...s.peerStates, [id]: state } }));
}

export function setRemoteMic(id: string, mic: boolean): void {
  useVoiceStore.setState((s) => ({ remoteMic: { ...s.remoteMic, [id]: mic } }));
}

export function setPeerStats(id: string, stats: PeerStats): void {
  useVoiceStore.setState((s) => ({ peerStats: { ...s.peerStats, [id]: stats } }));
}

export function setMicError(msg: string | null): void {
  useVoiceStore.setState({ micError: msg });
}

export function resetVoiceStore(): void {
  useVoiceStore.setState({
    levels: {},
    peerStates: {},
    peerStats: {},
    remoteMic: {},
    micError: null,
  });
}
