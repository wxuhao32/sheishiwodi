import { ArrowRight, LogIn, UserRound, Users } from "lucide-react";
import { AppBar } from "@/components/game/AppBar";
import { Button } from "@/components/ui/button";
import { useKeyboardReveal } from "@/lib/keyboard/ime";
import { useSocialStore } from "@/lib/social/store";
import { FriendList } from "@/features/friends/FriendList";

export function MultiplayerHomeScreen() {
  const backToHome = useSocialStore((s) => s.backToHome);
  const createRoom = useSocialStore((s) => s.createRoom);
  const joinRoom = useSocialStore((s) => s.joinRoom);
  const joinCode = useSocialStore((s) => s.joinCode);
  const setJoinCode = useSocialStore((s) => s.setJoinCode);
  const joinError = useSocialStore((s) => s.joinError);
  const friends = useSocialStore((s) => s.friends);
  const openFriends = useSocialStore((s) => s.openFriends);

  const onlineCount = friends.filter((f) => f.status === "online").length;

  // 键盘弹出时仅上移「加入房间」的输入行，页面其余结构保持稳定
  const joinInputRef = useKeyboardReveal<HTMLDivElement>();

  return (
    <div className="screen-enter flex h-full flex-col px-[4%] py-[3.5%]">
      <AppBar
        title="四人联机"
        subtitle="每人一台设备 · 创建或加入房间与好友对战"
        onBack={backToHome}
      />

      <div className="stagger-in mt-4 grid min-h-0 flex-1 grid-cols-3 gap-4">
        {/* 创建房间 */}
        <button
          type="button"
          onClick={createRoom}
          className="group flex min-h-0 flex-col justify-between rounded-3xl bg-surface p-6 text-left shadow-[var(--shadow-card)] transition-[transform,box-shadow] duration-200 ease-[var(--ease-out-soft)] hover:-translate-y-0.5 hover:shadow-[var(--shadow-float)] active:scale-[0.98]"
        >
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <Users className="size-6" />
          </span>
          <div>
            <h3 className="font-display text-xl text-fg">创建房间</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              生成房间号，邀请最多 3 位好友
            </p>
          </div>
          <span className="flex items-center gap-1 text-sm font-medium text-primary">
            立即创建
            <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-1" />
          </span>
        </button>

        {/* 加入房间 */}
        <div className="flex min-h-0 flex-col justify-between rounded-3xl bg-surface p-6 shadow-[var(--shadow-card)]">
          <div className="min-h-0">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <LogIn className="size-6" />
            </span>
            <h3 className="mt-4 font-display text-xl text-fg">加入房间</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              输入好友分享的房间号
            </p>
          </div>
          <div ref={joinInputRef} className="mt-4">
            <div className="flex gap-2">
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                maxLength={6}
                placeholder="房间号"
                className="h-11 min-w-0 flex-1 rounded-xl bg-surface-2 px-4 text-sm font-medium tracking-[0.24em] text-fg shadow-[var(--shadow-press)] outline-none placeholder:tracking-normal placeholder:text-subtle focus:ring-2 focus:ring-ring/30"
                onKeyDown={(e) => e.key === "Enter" && joinRoom()}
              />
              <Button onClick={joinRoom}>加入</Button>
            </div>
            {joinError ? (
              <p className="mt-2 text-micro text-undercover">{joinError}</p>
            ) : null}
          </div>
        </div>

        {/* 好友概览：标题 / 列表 / 底部按钮三段式，各自独立不互相遮挡 */}
        <div className="flex min-h-0 flex-col rounded-3xl bg-surface p-5 shadow-[var(--shadow-card)]">
          <div className="flex shrink-0 items-baseline justify-between">
            <h3 className="font-display text-xl text-fg">好友</h3>
            <p className="text-micro text-muted">{onlineCount} 人在线</p>
          </div>

          {/* 列表区：占满剩余空间，好友多时仅此区域滚动 */}
          <div className="chat-scroll mt-3 min-h-0 flex-1 overflow-y-auto">
            <FriendList friends={friends.slice(0, 3)} compact />
          </div>

          <Button
            variant="tonal"
            className="mt-3 shrink-0"
            onClick={() => openFriends("browse")}
          >
            <UserRound className="size-4" />
            查看全部好友
          </Button>
        </div>
      </div>
    </div>
  );
}
