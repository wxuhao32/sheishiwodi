import { DoorOpen, X } from "lucide-react";
import { Avatar } from "@/components/game/Avatar";
import { Button } from "@/components/ui/button";
import { useSocialStore } from "@/lib/social/store";

/**
 * 收到的房间邀请弹窗（联机）：
 *
 * 「XXX 邀请你加入谁是卧底房间」+ 接受 / 拒绝。
 * 接受后由服务器广播 room:state 引导进入房间；
 * 邀请 60 秒无人处理时由服务器自动回收。
 */
export function IncomingInviteOverlay() {
  const invite = useSocialStore((s) => s.incomingInvite);
  const respondIncomingInvite = useSocialStore((s) => s.respondIncomingInvite);
  if (!invite) return null;

  return (
    <div className="overlay-in absolute inset-0 z-50 flex items-center justify-center bg-fg/25 px-8">
      <div
        role="dialog"
        aria-modal
        aria-label="房间邀请"
        className="panel-in flex w-[min(420px,88%)] items-center gap-4 rounded-3xl bg-surface p-5 shadow-[var(--shadow-float)]"
      >
        <Avatar id={invite.fromAvatar} size={52} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-fg">
            {invite.fromName} 邀请你加入谁是卧底房间
          </p>
          <p className="mt-1 text-micro text-muted">
            房间号 <span className="tabular-nums tracking-[0.2em]">{invite.roomCode}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" onClick={() => respondIncomingInvite(true)}>
            <DoorOpen className="size-4" />
            接受
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => respondIncomingInvite(false)}
            aria-label="拒绝邀请"
          >
            <X className="size-4" />
            拒绝
          </Button>
        </div>
      </div>
    </div>
  );
}
