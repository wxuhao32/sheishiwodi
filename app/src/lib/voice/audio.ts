/**
 * 音频设备层（AudioManager）—— 麦克风采集 / 音量检测 / 远端播放。
 *
 * 职责边界：
 * - 采集约束显式开启 WebRTC 原生音频处理（AEC 回声消除 / NS 噪声抑制 /
 *   AGC 自动增益），不自研任何数字降噪算法
 * - AudioContext 仅用于音量分析（驱动 Speaking 指示，即 VAD 展示），
 *   绝不把麦克风接到 destination（避免本地回环啸叫）
 * - 远端流用独立 <audio> 元素播放：一个 peer 一个元素，杜绝重复播放；
 *   Capacitor Bridge 已设置 setMediaPlaybackRequiresUserGesture(false)
 * - Android WebView 的 AudioContext 需用户手势才能运行：全局 pointerdown
 *   兜底 resume（游戏中触摸频繁，实际几乎立即恢复）
 */
import { setLevel } from "./voiceStore";

/** 采集约束：WebRTC 原生音频处理三件套全开 */
const MIC_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
};

interface RemoteNode {
  el: HTMLAudioElement;
  analyser: AnalyserNode;
  data: Uint8Array<ArrayBuffer>;
}

let micStream: MediaStream | null = null;
let ctx: AudioContext | null = null;
let micAnalyser: AnalyserNode | null = null;
let micData: Uint8Array<ArrayBuffer> | null = null;
let rafId: number | null = null;
let resumed = false;
const remotes = new Map<string, RemoteNode>();

/* ------------------------------------------------------------------ */
/* AudioContext 管理                                                    */
/* ------------------------------------------------------------------ */

function ensureCtx(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    // WebView 自动播放策略：无手势时 ctx 处于 suspended，任何触摸都尝试恢复
    window.addEventListener(
      "pointerdown",
      () => {
        if (ctx && ctx.state === "suspended") void ctx.resume();
      },
      { passive: true },
    );
  }
  return ctx;
}

/** 音频引擎初始化（应用启动时调用一次；幂等）。 */
export function initAudioEngine(): void {
  ensureCtx();
}

/* ------------------------------------------------------------------ */
/* 麦克风                                                              */
/* ------------------------------------------------------------------ */

/**
 * 打开麦克风（真正的采集；Android 会经由 WebView 权限桥弹出系统授权）。
 * 返回音轨。权限被拒 / 无设备时抛错，由上层提示。
 */
export async function startMicCapture(): Promise<MediaStreamTrack> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("此设备不支持麦克风采集");
  }
  if (micStream) return micStream.getAudioTracks()[0];
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS });
  } catch (err) {
    // Android WebView 首次录音初始化偶发 NotReadableError：关闭原生处理重试一次
    // （参考 CET4Prep media.js 降级策略；正常设备几乎不会走到这里）
    const name = err instanceof Error ? err.name : String(err);
    if (name !== "NotReadableError") throw err;
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    });
  }
  const track = micStream.getAudioTracks()[0];
  if (!track) {
    stopMicCapture();
    throw new Error("麦克风不可用");
  }
  // 麦克风音量分析（仅展示用；analyser 不接 destination）
  const audioCtx = ensureCtx();
  if (audioCtx.state === "suspended") {
    // 开麦本身就是用户手势，直接恢复
    resumed = true;
    void audioCtx.resume();
  }
  const source = audioCtx.createMediaStreamSource(micStream);
  micAnalyser = audioCtx.createAnalyser();
  micAnalyser.fftSize = 512;
  micAnalyser.smoothingTimeConstant = 0.6;
  source.connect(micAnalyser);
  micData = new Uint8Array(micAnalyser.fftSize);
  startLoop();
  return track;
}

/** 关闭麦克风：停止全部音轨，真正结束采集，释放分析节点。 */
export function stopMicCapture(): void {
  if (micStream) {
    for (const t of micStream.getTracks()) t.stop();
    micStream = null;
  }
  micAnalyser = null;
  micData = null;
  if (rafId !== null && remotes.size === 0) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

export function getMicTrack(): MediaStreamTrack | null {
  return micStream?.getAudioTracks()[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* 静音占位音轨                                                        */
/* ------------------------------------------------------------------ */

let silentTrack: MediaStreamTrack | null = null;

/**
 * 静音占位音轨：本地未开麦时挂到 sender。
 *
 * 为什么必要：answerer 在未开麦时处理 offer，若 sender 无音轨，
 * Chrome 的 createAnswer 会把 m-line 方向降级为 recvonly（本地无轨可发）。
 * 之后开麦 replaceTrack 虽挂上真实音轨，但 SDP 方向仍为 recvonly，
 * RTP 永不发送 → 对方永远听不到。挂一个静音轨保证 sender 始终有 track，
 * SDP 恒为 sendrecv，开麦换真实轨即刻可发，无需重协商。
 */
export function ensureSilentTrack(): MediaStreamTrack | null {
  if (silentTrack && silentTrack.readyState === "live") return silentTrack;
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AC();
    const dest = ctx.createMediaStreamDestination();
    const src = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, ctx.sampleRate / 10, ctx.sampleRate);
    src.buffer = buf;
    src.loop = true;
    src.connect(dest);
    src.start();
    silentTrack = dest.stream.getAudioTracks()[0] ?? null;
  } catch {
    silentTrack = null;
  }
  return silentTrack;
}

/* ------------------------------------------------------------------ */
/* 远端播放                                                             */
/* ------------------------------------------------------------------ */

/** 挂接远端流（重复调用安全：同一 peer 复用同一个 audio 元素）。 */
export function attachRemoteStream(peerId: string, stream: MediaStream): void {
  const audioCtx = ensureCtx();
  if (audioCtx.state === "suspended" && !resumed) {
    void audioCtx.resume().then(() => {
      resumed = audioCtx.state === "running";
    });
  }
  let node = remotes.get(peerId);
  if (!node) {
    const el = document.createElement("audio");
    el.autoplay = true;
    el.setAttribute("playsinline", "");
    // Android WebView：未插入文档树的 audio 元素不会真正发声，
    // 必须挂载到 DOM（视觉隐藏，不占布局）
    el.style.cssText =
      "position:fixed;left:0;top:0;width:0;height:0;opacity:0;pointer-events:none;";
    document.body.appendChild(el);
    // 独立元素播放，绝不接入 AudioContext destination（避免双重播放/回环）
    el.srcObject = stream;
    void el.play().catch(() => {
      // 播放被拒（极少见）：挂载后的任意用户手势兜底重试
      const retry = () => {
        void el.play().catch(() => undefined);
        window.removeEventListener("pointerdown", retry);
      };
      window.addEventListener("pointerdown", retry);
    });
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.6;
    source.connect(analyser);
    node = { el, analyser, data: new Uint8Array(analyser.fftSize) };
    remotes.set(peerId, node);
    startLoop();
  } else {
    // 同一 peer 的流更新（重连）：仅换源
    node.el.srcObject = stream;
    void node.el.play().catch(() => undefined);
  }
}

/** 摘除远端流（玩家离开/连接关闭时调用）。 */
export function detachRemoteStream(peerId: string): void {
  const node = remotes.get(peerId);
  if (!node) return;
  node.el.srcObject = null;
  node.el.remove();
  remotes.delete(peerId);
  if (remotes.size === 0 && !micAnalyser && rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

/* ------------------------------------------------------------------ */
/* 音量检测循环（VAD 展示）                                             */
/* ------------------------------------------------------------------ */

function levelOf(analyser: AnalyserNode, data: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(data);
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const v = (data[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / data.length);
  // 人声 RMS 常见 0.02~0.3，放大映射到 0~1
  return Math.min(1, rms * 4);
}

function startLoop(): void {
  if (rafId !== null) return;
  const tick = () => {
    rafId = requestAnimationFrame(tick);
    if (micAnalyser && micData) {
      setLevel("me", levelOf(micAnalyser, micData));
    }
    for (const [id, node] of remotes) {
      setLevel(id, levelOf(node.analyser, node.data));
    }
  };
  rafId = requestAnimationFrame(tick);
}

/* ------------------------------------------------------------------ */
/* 全量释放（离开房间 / 对局结束 / 登出）                                */
/* ------------------------------------------------------------------ */

export function releaseAudio(): void {
  stopMicCapture();
  for (const id of [...remotes.keys()]) detachRemoteStream(id);
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (ctx) {
    void ctx.close().catch(() => undefined);
    ctx = null;
  }
}
