import type { ReactNode } from "react";
import type { Friend } from "@/lib/social/types";
import { FriendItem } from "./FriendItem";

/**
 * 好友列表：纵向单列排列的条目容器。
 *
 * - 条目间统一间距（gap），条目自身固定高度 → 整齐的视觉节奏
 * - 不做自身滚动：由父级提供滚动容器（Overlay 内容区 / 概览卡片列表区），
 *   避免嵌套滚动导致的手势冲突
 * - 条目数不限：1 条、3 条、更多条都按同一规则排列，
 *   超出父级可视范围时由父级滚动
 */
export function FriendList({
  friends,
  action,
  compact = false,
  empty = "暂无好友",
}: {
  friends: Friend[];
  /** 渲染每条好友右侧操作区的函数（如邀请按钮） */
  action?: (friend: Friend) => ReactNode;
  compact?: boolean;
  empty?: string;
}) {
  if (friends.length === 0) {
    return <p className="py-6 text-center text-micro text-subtle">{empty}</p>;
  }

  return (
    <div className="flex flex-col gap-2.5">
      {friends.map((friend) => (
        <FriendItem
          key={friend.id}
          friend={friend}
          compact={compact}
          action={action?.(friend)}
        />
      ))}
    </div>
  );
}
