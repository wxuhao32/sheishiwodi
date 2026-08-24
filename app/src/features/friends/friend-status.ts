/** 好友在线状态元数据（单一数据源，所有好友展示处复用） */
export const FRIEND_STATUS: Record<
  string,
  { text: string; dot: string; cls: string }
> = {
  online: { text: "在线", dot: "bg-civilian", cls: "text-civilian" },
  "in-game": { text: "游戏中", dot: "bg-primary", cls: "text-primary" },
  offline: { text: "离线", dot: "bg-border", cls: "text-subtle" },
};
