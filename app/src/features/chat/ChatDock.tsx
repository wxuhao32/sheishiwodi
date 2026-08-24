import { MessageCircle, Mic, MicOff } from "lucide-react";
import { useEffect } from "react";
import { useGameStore } from "@/lib/game/store";
import { useSocialStore } from "@/lib/social/store";
import { useVoiceStore } from "@/lib/voice/voiceStore";
import { cn } from "@/lib/utils";

/** 音量达到该等级（0~10）视为「正在说话」 */
const SPEAKING_LEVEL = 2;

/**
 * 游戏内交流悬浮按钮列：麦克风开关 + 文字聊天开关。
 *
 * 联机模式：麦克风由 WebRTC 音量检测（VAD）驱动「正在说话」声浪动画；
 * 演示模式：沿用发言阶段轮到本机玩家的模拟动画。
 */
export function ChatDock() {
  const chatOpen = useSocialStore((s) => s.chatOpen);
  const micOn = useSocialStore((s) => s.micOn);
  const netOnline = useSocialStore((s) => s.netOnline);
  const unread = useSocialStore((s) => s.unread);
  const toggleChat = useSocialStore((s) => s.toggleChat);
  const toggleMic = useSocialStore((s) => s.toggleMic);

  // 语音实时状态（联机时由 voiceManager 写入）
  const myLevel = useVoiceStore((s) => s.levels["me"] ?? 0);
  const micError = useVoiceStore((s) => s.micError);
  const peerStates = useVoiceStore((s) => s.peerStates);
  const peerStats = useVoiceStore((s) => s.peerStats);
  const roomPlayers = useSocialStore((s) => s.room?.players ?? []);

  // WebRTC 连接状态徽章（诊断用：房间里有其他玩家时才显示）
  const peerList = Object.values(peerStates);
  const connBadge =
    peerList.length === 0
      ? null
      : peerList.some((p) => p === "failed")
        ? ("failed" as const)
        : peerList.every((p) => p === "connected")
          ? ("ok" as const)
          : ("connecting" as const);

  // 语音连接诊断（联机且已建立连接时显示每路收发字节/本机音轨）
  const peerIds = Object.keys(peerStats);
  const kb = (n: number) => `${(n / 1024).toFixed(0)}K`;
  const peerName = (id: string) =>
    roomPlayers.find((p) => p.id === id)?.name ?? `#${id.slice(-4)}`;

  // 演示模式：语音开启 + 发言阶段轮到本机玩家
  const speakingInGame = useGameStore(
    (s) => s.screen === "play" && s.currentPlayerId === s.myPlayerId,
  );
  const voiceActive = micOn && (netOnline ? myLevel >= SPEAKING_LEVEL : speakingInGame);

  // 权限提示几秒后自动消失（避免长期遮挡）
  useEffect(() => {
    if (!micError) return;
    const t = setTimeout(() => useVoiceStore.setState({ micError: null }), 4000);
    return () => clearTimeout(t);
  }, [micError]);

  return (
    <div className="absolute top-1/2 right-3 z-30 flex -translate-y-1/2 flex-col gap-3">
      <button
        type="button"
        onClick={toggleMic}
        aria-label={micOn ? "关闭麦克风" : "开启麦克风"}
        aria-pressed={micOn}
        className={cn(
          "relative flex size-12 items-center justify-center rounded-full shadow-[var(--shadow-card)] transition-[background-color,color,transform] duration-150 ease-[var(--ease-press)] active:scale-[0.94]",
          micOn
            ? "bg-primary text-primary-fg"
            : "bg-surface text-muted hover:text-fg",
        )}
      >
        {micOn ? <Mic className="size-5" /> : <MicOff className="size-5" />}
        {connBadge ? (
          <span
            title={
              connBadge === "ok"
                ? "语音已连接"
                : connBadge === "connecting"
                  ? "语音连接中……"
                  : "语音连接失败，网络受限"
            }
            className={cn(
              "absolute -top-0.5 -left-0.5 size-3 rounded-full ring-2 ring-surface",
              connBadge === "ok" && "bg-emerald-500",
              connBadge === "connecting" && "animate-pulse bg-amber-500",
              connBadge === "failed" && "bg-rose-500",
            )}
          />
        ) : null}
        {voiceActive ? (
          <span className="mic-bars absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-surface px-1.5 py-1 text-primary shadow-[var(--shadow-press)]">
            <span />
            <span />
            <span />
            <span />
          </span>
        ) : micOn ? (
          <span className="absolute -top-0.5 -right-0.5 size-3 animate-pulse rounded-full bg-civilian ring-2 ring-surface" />
        ) : null}
      </button>

      {micError ? (
        <div
          role="alert"
          className="absolute top-1/2 right-14 w-max max-w-56 -translate-y-1/2 rounded-xl border border-border bg-surface px-3 py-2 text-micro leading-relaxed text-fg shadow-[var(--shadow-float)]"
        >
          {micError}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => toggleChat()}
        aria-label="文字聊天"
        aria-pressed={chatOpen}
        className={cn(
          "relative flex size-12 items-center justify-center rounded-full shadow-[var(--shadow-card)] transition-[background-color,color,transform] duration-150 ease-[var(--ease-press)] active:scale-[0.94]",
          chatOpen
            ? "bg-primary text-primary-fg"
            : "bg-surface text-muted hover:text-fg",
        )}
      >
        <MessageCircle className="size-5" />
        {!chatOpen && unread > 0 ? (
          <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-undercover px-1 text-[0.65rem] font-medium text-undercover-fg">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>

      {/* 语音连接诊断（联机调试用）：每路 发↑/收↓/本机音轨 */}
      {netOnline && peerIds.length > 0 ? (
        <div className="rounded-xl border border-border bg-surface/90 px-2 py-1.5 text-[0.6rem] leading-relaxed text-muted shadow-[var(--shadow-card)]">
          {peerIds.map((id) => {
            const s = peerStats[id];
            return (
              <div key={id} className="whitespace-nowrap">
                {peerName(id)} ↑{kb(s?.sendBytes ?? 0)} ↓{kb(s?.recvBytes ?? 0)}{" "}
                <span className={s?.hasLocalTrack ? "text-emerald-500" : "text-rose-500"}>
                  轨{s?.hasLocalTrack ? "✓" : "✗"}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
