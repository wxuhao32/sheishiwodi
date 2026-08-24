import { Check, Crown, UserRound } from "lucide-react";
import { Avatar } from "@/components/game/Avatar";
import type { RoomPlayer } from "@/lib/social/types";
import { cn } from "@/lib/utils";

/** 房间内玩家卡片（风格与游戏内 PlayerCard 一致） */
export function RoomPlayerCard({ player }: { player: RoomPlayer }) {
  return (
    <div className="relative flex h-full min-h-0 flex-col items-center justify-center rounded-3xl bg-surface px-3 py-3 text-center shadow-[var(--shadow-card)]">
      {player.isHost ? (
        <span className="absolute top-2.5 left-2.5 flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-micro font-medium tracking-wide text-primary">
          <Crown className="size-3" />
          房主
        </span>
      ) : null}
      {player.isMe ? (
        <span className="absolute top-2.5 right-2.5 rounded-full bg-primary/10 px-2 py-0.5 text-micro font-medium tracking-wide text-primary">
          你
        </span>
      ) : null}
      {player.isReady && !player.isMe ? (
        <span className="absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full bg-civilian text-civilian-fg">
          <Check className="size-3.5" strokeWidth={2.5} />
        </span>
      ) : null}
      <Avatar id={player.avatar} size={52} className="mt-1" />
      <p className="mt-2 text-sm font-medium tracking-wide">{player.name}</p>
      {player.uid6 ? (
        <p className="mt-0.5 text-micro tabular-nums tracking-[0.12em] text-subtle">
          {player.uid6}
        </p>
      ) : null}
      <p
        className={cn(
          "mt-1 text-micro",
          player.isReady ? "text-civilian" : "text-subtle",
        )}
      >
        {player.isReady ? "已准备" : "未准备"}
      </p>
    </div>
  );
}

/** 房间空位：房主点击可直接邀请好友 */
export function RoomEmptySlot({
  onInvite,
  hint,
}: {
  onInvite?: () => void;
  hint: string;
}) {
  const Wrapper = onInvite ? "button" : "div";
  return (
    <Wrapper
      {...(onInvite ? { type: "button" as const, onClick: onInvite } : {})}
      className={cn(
        "flex h-full min-h-0 flex-col items-center justify-center rounded-3xl bg-surface-2/80 px-3 text-center shadow-[var(--shadow-press)]",
        onInvite && "transition-transform duration-150 ease-[var(--ease-press)] hover:bg-surface-2 active:scale-[0.98]",
      )}
    >
      <div className="waiting-dot flex size-12 items-center justify-center rounded-full bg-border text-surface">
        <UserRound className="size-5" />
      </div>
      <p className="mt-3 text-xs text-subtle">{hint}</p>
    </Wrapper>
  );
}
