import type { AvatarId } from "@/lib/game/types";

export interface UserProfile {
  id: string;
  /** 全局唯一 6 位数字 ID（服务器分配，永久绑定） */
  uid6?: string;
  name: string;
  avatar: AvatarId;
  bio: string;
}

export type FriendStatus = "online" | "in-game" | "offline";

export interface Friend {
  id: string;
  uid6?: string;
  name: string;
  avatar: AvatarId;
  status: FriendStatus;
}

/** 邀请状态：发送中 → 已发送 → 已接受 / 已拒绝 */
export type InviteState = "sending" | "sent" | "accepted" | "declined";

export interface RoomPlayer {
  id: string;
  uid6?: string;
  name: string;
  avatar: AvatarId;
  isHost: boolean;
  isMe: boolean;
  isReady: boolean;
}

export interface RoomState {
  code: string;
  isHost: boolean;
  players: RoomPlayer[];
}

/** 收到的好友申请（待处理） */
export interface FriendRequest {
  id: number;
  from: { id: string; uid6?: string; name: string; avatar: AvatarId };
}

/** 用户搜索结果（relation 表示与我的关系） */
export interface SearchedUser {
  id: string;
  uid6?: string;
  username: string;
  name: string;
  avatar: AvatarId;
  relation: "none" | "pending_out" | "pending_in" | "friend";
}

/** 收到的房间邀请（联机：XXX 邀请你加入房间） */
export interface IncomingInvite {
  id: number;
  roomCode: string;
  fromName: string;
  fromAvatar: AvatarId;
}

export interface ChatMessage {
  id: number;
  /** null 表示系统提示 */
  from: { name: string; avatar: AvatarId } | null;
  text: string;
  mine: boolean;
}

export type FriendsOverlayMode = "browse" | "invite";
