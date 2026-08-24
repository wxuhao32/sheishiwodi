import { Check } from "lucide-react";
import { Avatar } from "@/components/game/Avatar";
import { SpeechBubble } from "@/components/game/SpeechBubble";
import { Button } from "@/components/ui/button";
import type { PublicPlayer } from "@/lib/game/types";
import { cn } from "@/lib/utils";

type CardMode = "lobby" | "play" | "vote" | "tally" | "result";

/**
 * 玩家卡片。
 *
 * 气泡布局规则（所有玩家一致，无逐玩家硬编码坐标）：
 * - 卡片纵向两段式：上部「身份簇」（头像/名字/状态/确认按钮）在剩余
 *   空间内垂直居中；下部「发言气泡」通过文档流锚定在卡片底部
 * - 气泡尾巴朝上指向本卡头像 → 一眼可知是谁说的
 * - 气泡只占卡片自身底部空间：不遮挡头像/名字、不越界遮挡相邻卡片
 *   或顶部倒计时；长文本自动换行（SpeechBubble 内 line-clamp 限高）
 * - 无气泡时身份簇自动在整卡居中，布局在不同横屏分辨率下稳定
 */
export function PlayerCard({
  player,
  mode,
  speech,
  votes,
  selected,
  current,
  onClick,
  disabled,
  maxVotes,
  onConfirm,
  voiceActive,
}: {
  player: PublicPlayer | null;
  mode: CardMode;
  speech?: string;
  votes?: number;
  selected?: boolean;
  current?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  maxVotes?: number;
  /** 发言确认回调：仅「已完成发言且未确认」的本机操作者卡片会出现「确认」按钮 */
  onConfirm?: () => void;
  /** 语音频道中该玩家正在说话（演示态，接真实语音后由音量检测驱动） */
  voiceActive?: boolean;
}) {
  if (!player || !player.joined) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center rounded-3xl bg-surface-2/80 px-3 text-center shadow-[var(--shadow-press)]">
        <div className="waiting-dot size-12 rounded-full bg-border" />
        <p className="mt-3 text-xs text-subtle">等待加入</p>
      </div>
    );
  }

  const clickable = Boolean(onClick) && !disabled && player.isAlive;
  const Wrapper = clickable ? "button" : "div";
  // 发言确认按钮：该玩家已完成发言、尚未确认，且本机可替其操作时出现
  const confirmable =
    mode === "play" &&
    Boolean(onConfirm) &&
    player.hasSpoken &&
    !player.hasConfirmed;

  return (
    <Wrapper
      {...(clickable ? { type: "button" as const } : {})}
      onClick={clickable ? onClick : undefined}
      className={cn(
        "relative flex h-full min-h-0 flex-col rounded-3xl bg-surface px-3 py-3 text-center shadow-[var(--shadow-card)] transition-[transform,box-shadow,background-color] duration-200 ease-[var(--ease-out-soft)]",
        current && "pulse-ring ring-2 ring-primary/45",
        selected && "bg-primary-soft ring-2 ring-primary shadow-[var(--shadow-float)]",
        !player.isAlive && "opacity-45 grayscale",
        clickable && "hover:-translate-y-0.5 enabled:active:scale-[0.98]",
        disabled && "cursor-default",
      )}
    >
      {player.isHuman && (
        <span className="absolute top-2.5 left-2.5 rounded-full bg-primary/10 px-2 py-0.5 text-micro font-medium tracking-wide text-primary">
          你
        </span>
      )}
      {mode === "vote" && selected && (
        <span className="absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full bg-primary text-primary-fg">
          <Check className="size-3.5" strokeWidth={2.5} />
        </span>
      )}
      {mode === "tally" && typeof votes === "number" && (
        <span className="absolute top-2.5 right-2.5 min-w-6 rounded-full bg-fg px-1.5 py-0.5 text-micro font-medium tabular-nums text-bg">
          {votes} 票
        </span>
      )}

      {/* 上部身份簇：在气泡以外的剩余空间内垂直居中 */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
        <Avatar id={player.avatar} size={52} />
        <p className="mt-2 text-sm font-medium tracking-wide">{player.name}</p>
        {confirmable ? (
          <Button
            size="sm"
            className="mt-2 h-8"
            onClick={(e) => {
              e.stopPropagation();
              onConfirm?.();
            }}
          >
            确认
          </Button>
        ) : (
          <StatusLine player={player} mode={mode} current={current} selected={selected} />
        )}
        {/* 语音说话中指示（跟随语音频道状态） */}
        {voiceActive ? (
          <span
            className="mic-bars mt-1.5 text-primary"
            aria-label={`${player.name} 正在语音说话`}
          >
            <span />
            <span />
            <span />
            <span />
          </span>
        ) : null}
      </div>

      {/* 下部：发言气泡锚定卡片底部（尾巴上指头像），不占身份簇空间 */}
      {mode === "play" && speech ? <SpeechBubble text={speech} /> : null}

      {mode === "tally" && typeof votes === "number" && (
        <div className="mt-2 shrink-0">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className={cn(
                "vote-bar h-full rounded-full",
                selected ? "bg-primary" : "bg-fg/25",
              )}
              style={{
                width:
                  maxVotes && votes > 0
                    ? `${Math.max(12, (votes / maxVotes) * 100)}%`
                    : "0%",
              }}
            />
          </div>
        </div>
      )}
    </Wrapper>
  );
}

function StatusLine({
  player,
  mode,
  current,
  selected,
}: {
  player: PublicPlayer;
  mode: CardMode;
  current?: boolean;
  selected?: boolean;
}) {
  if (!player.isAlive) {
    return <p className="mt-1 text-micro text-undercover">已出局</p>;
  }
  if (mode === "lobby") {
    return (
      <p className={cn("mt-1 text-micro", player.isReady ? "text-civilian" : "text-subtle")}>
        {player.isReady ? "已准备" : "未准备"}
      </p>
    );
  }
  if (mode === "play") {
    if (current && !player.hasSpoken) {
      return (
        <p className="speaking-dots mt-1 flex items-center justify-center gap-1 text-micro text-primary">
          发言中
          <span className="inline-block size-1 rounded-full bg-primary" />
          <span className="inline-block size-1 rounded-full bg-primary" />
          <span className="inline-block size-1 rounded-full bg-primary" />
        </p>
      );
    }
    if (player.hasSpoken && !player.hasConfirmed) {
      return <p className="mt-1 text-micro font-medium text-primary">待确认</p>;
    }
    if (player.hasConfirmed) {
      return <p className="mt-1 text-micro text-civilian">已确认</p>;
    }
    return <p className="mt-1 text-micro text-subtle">未发言</p>;
  }
  if (mode === "vote") {
    if (selected) return <p className="mt-1 text-micro font-medium text-primary">已选择</p>;
    if (player.hasVoted) return <p className="mt-1 text-micro text-muted">已投票</p>;
    return <p className="mt-1 text-micro text-subtle">待投票</p>;
  }
  return <p className="mt-1 text-micro text-muted">在场</p>;
}
