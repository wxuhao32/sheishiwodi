import type { ReactNode } from "react";
import { Avatar } from "@/components/game/Avatar";
import type { Friend } from "@/lib/social/types";
import { cn } from "@/lib/utils";
import { FRIEND_STATUS } from "./friend-status";

/**
 * 好友 Item：单条好友信息的统一展示单元。
 *
 * 布局约束（所有实例一致，保证列表整齐）：
 * - 整行固定高度（标准 64px / 紧凑 48px），不随内容变化
 * - 头像、用户名、在线状态、右侧操作区严格垂直居中对齐
 * - 用户名超长截断（truncate），不撑破行宽
 * - 右侧操作区（邀请按钮等）通过 action 插槽注入，shrink-0 不被压缩
 */
export function FriendItem({
  friend,
  action,
  compact = false,
}: {
  friend: Friend;
  /** 右侧操作区（邀请按钮 / 状态徽标等） */
  action?: ReactNode;
  /** 紧凑模式：用于空间受限的概览卡片 */
  compact?: boolean;
}) {
  const status = FRIEND_STATUS[friend.status] ?? FRIEND_STATUS.offline;

  return (
    <div
      className={cn(
        "flex w-full shrink-0 items-center gap-3 rounded-2xl bg-bg px-4",
        compact ? "h-12" : "h-16",
      )}
    >
      <Avatar id={friend.avatar} size={compact ? 28 : 40} />

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">
          {friend.name}
          {friend.uid6 ? (
            <span className="ml-1.5 text-micro font-normal tabular-nums text-subtle">
              {friend.uid6}
            </span>
          ) : null}
        </p>
        <p className="mt-0.5 flex items-center gap-1.5 text-micro">
          <span className={cn("size-1.5 shrink-0 rounded-full", status.dot)} />
          <span className={status.cls}>{status.text}</span>
        </p>
      </div>

      {action ? <div className="flex shrink-0 items-center">{action}</div> : null}
    </div>
  );
}
