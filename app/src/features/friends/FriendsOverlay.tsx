import { Check, Loader2, RotateCcw, Search, UserRoundPlus } from "lucide-react";
import { Overlay } from "@/components/game/Overlay";
import { Avatar } from "@/components/game/Avatar";
import { Button } from "@/components/ui/button";
import { useSocialStore } from "@/lib/social/store";
import type { SearchedUser } from "@/lib/social/types";
import { FriendList } from "./FriendList";

/**
 * 好友 / 邀请好友弹层：
 *
 * 层级结构（标题与列表完全分离，互不遮挡）：
 *   Overlay
 *   ├── 标题行「好友列表 / 邀请好友」（固定，永不滚动）
 *   └── 内容滚动区
 *       ├── 搜索添加（联机：搜用户 + 发申请）
 *       ├── 好友申请（联机：接受 / 拒绝）
 *       └── FriendList（单列、统一条目高度、统一间距）
 *
 * 好友再多也只是列表区域滚动，标题与卡片结构稳定。
 */
export function FriendsOverlay() {
  const friendsOpen = useSocialStore((s) => s.friendsOpen);
  const friendsMode = useSocialStore((s) => s.friendsMode);
  const friends = useSocialStore((s) => s.friends);
  const invites = useSocialStore((s) => s.invites);
  const room = useSocialStore((s) => s.room);
  const netOnline = useSocialStore((s) => s.netOnline);
  const closeFriends = useSocialStore((s) => s.closeFriends);
  const inviteFriend = useSocialStore((s) => s.inviteFriend);

  if (!friendsOpen) return null;
  const inviteMode = friendsMode === "invite";

  return (
    <Overlay
      title={inviteMode ? "邀请好友" : "好友列表"}
      onClose={closeFriends}
    >
      {inviteMode ? (
        <>
          <FriendList
            friends={friends}
            action={
              (friend) => (
                <InviteButton
                  state={invites[friend.id]}
                  inRoom={room?.players.some((p) => p.id === friend.id) ?? false}
                  roomFull={(room?.players.length ?? 0) >= 4}
                  online={friend.status !== "offline"}
                  onInvite={() => inviteFriend(friend.id)}
                />
              )
            }
          />
          <p className="mt-3 text-micro leading-relaxed text-subtle">
            {netOnline
              ? "被邀请的好友会收到弹窗通知，接受后自动进入本房间。"
              : "演示阶段：好友接受邀请后将自动加入房间并准备；被拒绝后可重新邀请。"}
          </p>
        </>
      ) : (
        <>
          {netOnline ? <SearchSection /> : null}
          {netOnline ? <RequestsSection /> : null}
          <FriendList friends={friends} empty={netOnline ? "暂无好友，先搜索添加吧" : "暂无好友"} />
          {!netOnline ? (
            <p className="mt-3 text-micro leading-relaxed text-subtle">
              演示模式：在登录页右上角配置联机服务器后，可搜索真实用户并添加好友。
            </p>
          ) : null}
        </>
      )}
    </Overlay>
  );
}

/* ------------------------------------------------------------------ */
/* 搜索添加（联机）                                                      */
/* ------------------------------------------------------------------ */

function SearchSection() {
  const searchQuery = useSocialStore((s) => s.searchQuery);
  const setSearchQuery = useSocialStore((s) => s.setSearchQuery);
  const searchUsers = useSocialStore((s) => s.searchUsers);
  const searchResults = useSocialStore((s) => s.searchResults);
  const searching = useSocialStore((s) => s.searching);
  const searchError = useSocialStore((s) => s.searchError);
  const sendFriendRequest = useSocialStore((s) => s.sendFriendRequest);

  return (
    <section className="mb-4">
      <h3 className="mb-2 text-sm font-medium text-fg">搜索添加</h3>
      <div className="flex gap-2">
        <input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && searchUsers()}
          maxLength={16}
          placeholder="输入 6 位 ID / 用户名 / 昵称"
          inputMode="text"
          className="h-10 min-w-0 flex-1 rounded-xl bg-surface-2 px-3.5 text-sm text-fg shadow-[var(--shadow-press)] outline-none placeholder:text-subtle focus:ring-2 focus:ring-ring/30"
        />
        <Button size="sm" variant="tonal" onClick={searchUsers} disabled={searching}>
          {searching ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Search className="size-4" />
          )}
          搜索
        </Button>
      </div>
      {searchError ? (
        <p className="mt-2 text-micro text-undercover">{searchError}</p>
      ) : null}
      {searchResults.length > 0 ? (
        <div className="mt-2.5 flex flex-col gap-2.5">
          {searchResults.map((u) => (
            <SearchedRow key={u.id} user={u} onAdd={() => sendFriendRequest(u.id)} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function SearchedRow({ user, onAdd }: { user: SearchedUser; onAdd: () => void }) {
  return (
    <div className="flex h-14 w-full shrink-0 items-center gap-3 rounded-2xl bg-bg px-4">
      <Avatar id={user.avatar} size={34} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">{user.name}</p>
        {user.uid6 ? (
          <p className="text-micro tabular-nums text-subtle">ID {user.uid6}</p>
        ) : (
          <p className="truncate text-micro text-subtle">@{user.username}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center">
        {user.relation === "friend" ? (
          <span className="flex items-center gap-1 text-micro text-civilian">
            <Check className="size-3.5" />
            已是好友
          </span>
        ) : user.relation === "pending_out" ? (
          <span className="text-micro text-subtle">已申请</span>
        ) : user.relation === "pending_in" ? (
          <span className="text-micro text-primary">待你处理</span>
        ) : (
          <Button size="sm" variant="tonal" onClick={onAdd}>
            <UserRoundPlus className="size-3.5" />
            添加
          </Button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 好友申请（联机）                                                      */
/* ------------------------------------------------------------------ */

function RequestsSection() {
  const friendRequests = useSocialStore((s) => s.friendRequests);
  const respondFriendRequest = useSocialStore((s) => s.respondFriendRequest);
  if (friendRequests.length === 0) return null;

  return (
    <section className="mb-4">
      <h3 className="mb-2 text-sm font-medium text-fg">
        好友申请
        <span className="ml-1.5 rounded-full bg-primary-soft px-1.5 text-micro text-primary">
          {friendRequests.length}
        </span>
      </h3>
      <div className="flex flex-col gap-2.5">
        {friendRequests.map((r) => (
          <div key={r.id} className="flex h-14 w-full shrink-0 items-center gap-3 rounded-2xl bg-bg px-4">
            <Avatar id={r.from.avatar} size={34} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-fg">{r.from.name}</p>
              <p className="text-micro text-subtle">请求添加你为好友</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="sm" onClick={() => respondFriendRequest(r.id, true)}>
                接受
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => respondFriendRequest(r.id, false)}
              >
                拒绝
              </Button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 邀请按钮（invite 模式）                                               */
/* ------------------------------------------------------------------ */

function InviteButton({
  state,
  inRoom,
  roomFull,
  online,
  onInvite,
}: {
  state: string | undefined;
  inRoom: boolean;
  roomFull: boolean;
  online: boolean;
  onInvite: () => void;
}) {
  if (inRoom) {
    return (
      <span className="flex items-center gap-1 text-micro text-civilian">
        <Check className="size-3.5" />
        已在房间
      </span>
    );
  }
  if (state === "accepted") {
    return (
      <span className="flex items-center gap-1 text-micro text-civilian">
        <Check className="size-3.5" />
        已接受
      </span>
    );
  }
  if (state === "sending") {
    return <span className="text-micro text-subtle">发送中…</span>;
  }
  if (state === "sent") {
    return <span className="text-micro text-primary">等待接受…</span>;
  }
  if (state === "declined") {
    return (
      <Button size="sm" variant="outline" onClick={onInvite}>
        <RotateCcw className="size-3.5" />
        重新邀请
      </Button>
    );
  }
  if (!online) {
    return <span className="text-micro text-subtle">离线</span>;
  }
  if (roomFull) {
    return <span className="text-micro text-subtle">房间已满</span>;
  }
  return (
    <Button size="sm" variant="tonal" onClick={onInvite}>
      <UserRoundPlus className="size-3.5" />
      邀请
    </Button>
  );
}
