/**
 * 联机社交层：真实后端的动作实现 + WS 事件路由。
 *
 * 分工约定：
 * - store.ts 只持有状态；联机模式下各动作委托给本模块
 * - 本模块是 wsManager 的唯一社交订阅点（对局快照由
 *   OnlineGameSession 自行订阅，互不干扰）
 * - 服务器是房间/对局的唯一状态源：所有 room:* / chat:* 推送
 *   到达后写入 store，客户端不做乐观推演
 *
 * 事件路由（下行 → store）：
 *   room:state     → room（含 status=playing 时进入对局视图）
 *   room:invite    → incomingInvite（弹层确认接受/拒绝）
 *   chat:message   → chat 追加（按消息 id 去重）
 *   chat:history   → chat 全量替换（加入房间时）
 *   friends:update → 好友列表刷新（防抖）
 *   auth:expired   → 清理登录态回首页
 */
import { navigate, useNavigationStore } from "@/lib/navigation/store";
import { useGameStore } from "@/lib/game/store";
import type { AvatarId } from "@/lib/game/types";
import {
  ApiError,
  authApi,
  friendsApi,
  roomsApi,
  saveTokens,
  usersApi,
  type FriendDTO,
  type FriendRequestDTO,
  type RoomDTO,
  type SearchedUserDTO,
} from "@/lib/net/api";
import { getServerUrl } from "@/lib/net/config";
import { loadAuth, updateAuthUser, type NetUser } from "@/lib/net/tokens";
import { wsManager } from "@/lib/net/ws";
import { voiceManager } from "@/lib/voice/voiceManager";
import type {
  ChatMessage,
  Friend,
  FriendRequest,
  IncomingInvite,
  RoomPlayer,
  RoomState,
  SearchedUser,
  UserProfile,
} from "./types";
import { clearDemoUser, useSocialStore } from "./store";

/* ------------------------------------------------------------------ */
/* 映射工具（服务器 DTO → 客户端模型）                                   */
/* ------------------------------------------------------------------ */

const AVATARS: AvatarId[] = ["ning", "lin", "man", "bei"];

function toAvatar(v: unknown): AvatarId {
  return AVATARS.includes(v as AvatarId) ? (v as AvatarId) : "ning";
}

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return "操作失败，请稍后重试";
}

function myId(): string {
  return loadAuth()?.user.id ?? "";
}

function mapUser(u: NetUser): UserProfile {
  return {
    id: u.id,
    uid6: u.uid6,
    name: u.name,
    avatar: toAvatar(u.avatar),
    bio: u.uid6 ? `ID：${u.uid6}` : `账号 @${u.username}`,
  };
}

function mapFriend(f: FriendDTO): Friend {
  return {
    id: f.id,
    uid6: f.uid6,
    name: f.name,
    avatar: toAvatar(f.avatar),
    status: f.status,
  };
}

function mapRequest(r: FriendRequestDTO): FriendRequest {
  return {
    id: r.id,
    from: { id: r.from.id, uid6: r.from.uid6, name: r.from.name, avatar: toAvatar(r.from.avatar) },
  };
}

function mapSearched(u: SearchedUserDTO): SearchedUser {
  return {
    id: u.id,
    uid6: u.uid6,
    username: u.username,
    name: u.name,
    avatar: toAvatar(u.avatar),
    relation: u.relation,
  };
}

function mapRoom(r: RoomDTO): RoomState {
  const players: RoomPlayer[] = r.players.map((p) => ({
    id: p.id,
    uid6: p.uid6,
    name: p.name,
    avatar: toAvatar(p.avatar),
    isHost: p.isHost,
    isMe: p.isMe,
    isReady: p.isReady,
  }));
  return { code: r.code, isHost: r.isHost, players };
}

interface ChatMsgDTO {
  id: number;
  from: { id: string; name: string; avatar: string } | null;
  text: string;
  kind: string;
}

function mapChat(m: ChatMsgDTO): ChatMessage {
  const uid = myId();
  return {
    id: m.id,
    from: m.from
      ? { name: m.from.name, avatar: toAvatar(m.from.avatar) }
      : null,
    text: m.text,
    mine: !!m.from && m.from.id === uid,
  };
}

/* ------------------------------------------------------------------ */
/* 房间状态应用（含导航流转）                                            */
/* ------------------------------------------------------------------ */

function applyRoomState(dto: RoomDTO, opts?: { navigate?: boolean }): void {
  const prev = useSocialStore.getState().room;
  const room = mapRoom(dto);
  useSocialStore.setState({ room });
  // 语音 mesh 跟随房间成员增删 PeerConnection（幂等；离开房间传 null）
  voiceManager.syncRoom(room);

  const view = useNavigationStore.getState().view;
  if (dto.status === "playing") {
    // 服务器开局 → 所有人进入对局视图（游戏画面由快照驱动）
    if (view !== "game") useGameStore.getState().openOnline();
    return;
  }
  if (view === "game" && useGameStore.getState().session) {
    // play_again 后房间回到 waiting → 退回房间大厅
    useGameStore.getState().exitToRoom();
    return;
  }
  if (opts?.navigate || (!prev && view !== "game")) {
    navigate.go("room");
  }
}

/* ------------------------------------------------------------------ */
/* 初始化：应用启动时调用一次                                            */
/* ------------------------------------------------------------------ */

let inited = false;

export function initSocialNet(): void {
  if (inited) return;
  inited = true;

  wsManager.on("room:state", (m) => {
    const dto = m.room as RoomDTO | undefined;
    if (dto) applyRoomState(dto);
  });

  wsManager.on("room:invite", (m) => {
    const inv = m.invite as
      | { id: number; roomCode: string; from: { id: string; name: string; avatar: string } }
      | undefined;
    if (!inv) return;
    const cur = useSocialStore.getState().incomingInvite;
    if (cur) return; // 已有待处理邀请：新邀请由服务器侧 sweep 兜底
    const invite: IncomingInvite = {
      id: inv.id,
      roomCode: inv.roomCode,
      fromName: inv.from.name,
      fromAvatar: toAvatar(inv.from.avatar),
    };
    useSocialStore.setState({ incomingInvite: invite });
  });

  wsManager.on("chat:message", (m) => {
    const dto = m.message as ChatMsgDTO | undefined;
    if (!dto) return;
    const msg = mapChat(dto);
    const s = useSocialStore.getState();
    if (s.chat.some((c) => c.id === msg.id)) return; // 广播去重
    useSocialStore.setState({
      chat: [...s.chat, msg],
      unread: s.chatOpen || msg.mine ? s.unread : s.unread + 1,
    });
  });

  wsManager.on("chat:history", (m) => {
    const msgs = (m.messages as ChatMsgDTO[] | undefined) ?? [];
    const s = useSocialStore.getState();
    // 合并去重：重连补发时本地可能已收到 history 之后的新消息（id 全局唯一）
    const byId = new Map<number, ReturnType<typeof mapChat>>();
    for (const dto of msgs) {
      const msg = mapChat(dto);
      byId.set(msg.id, msg);
    }
    for (const c of s.chat) {
      if (!byId.has(c.id)) byId.set(c.id, c);
    }
    const chat = [...byId.values()].sort((a, b) => a.id - b.id);
    useSocialStore.setState({ chat, unread: 0 });
  });

  wsManager.on("friends:update", () => scheduleRefreshFriends());

  // 语音：WS 仅承载信令与状态（SDP/ICE/mic 开关），音频流走 WebRTC P2P
  wsManager.on("voice:signal", (m) => voiceManager.handleSignal(m));
  wsManager.on("voice:state", (m) => voiceManager.handleRemoteMicState(m));
  voiceManager.init();

  wsManager.on("auth:expired", () => expireLogout());

  // 恢复已保存的登录态（token 失效由 WS 4401 → 刷新 → 失败 → auth:expired 兜底）
  if (!getServerUrl()) return;
  const auth = loadAuth();
  if (!auth) return;
  useSocialStore.setState({
    netOnline: true,
    user: mapUser(auth.user),
    friends: [],
  });
  wsManager.connect();
  void refreshFriends();
  // 拉取最新用户信息（旧缓存可能缺 uid6 等 新字段）
  void authApi
    .me()
    .then(({ user }) => {
      updateAuthUser(user);
      const cur = useSocialStore.getState().user;
      if (cur && cur.id === user.id) {
        useSocialStore.setState({ user: mapUser(user) });
      }
    })
    .catch(() => undefined);
}

/* ------------------------------------------------------------------ */
/* 账号                                                                */
/* ------------------------------------------------------------------ */

function onAuthed(user: UserProfile): void {
  clearDemoUser(); // 服务器账号优先，清除历史演示账号
  useSocialStore.setState({
    netOnline: true,
    user,
    friends: [],
    friendRequests: [],
    searchResults: [],
    joinError: null,
  });
  wsManager.connect();
  void refreshFriends();
  useSocialStore.getState().finishAuth(user);
}

export async function netLogin(
  username: string,
  password: string,
): Promise<string | null> {
  const name = username.trim();
  if (!name) return "请输入用户名";
  if (!password) return "请输入密码";
  try {
    const data = await authApi.login(name, password);
    saveTokens(data);
    onAuthed(mapUser(data.user));
    return null;
  } catch (e) {
    return errText(e);
  }
}

export async function netRegister(
  username: string,
  nickname: string,
  password: string,
): Promise<string | null> {
  const name = username.trim();
  const nick = nickname.trim();
  if (!name) return "请输入用户名";
  if (name.length < 2) return "用户名至少 2 个字符";
  if (!password) return "请输入密码";
  if (password.length < 6) return "密码至少 6 位";
  try {
    const data = await authApi.register(name, nick || name, password);
    saveTokens(data);
    onAuthed(mapUser(data.user));
    return null;
  } catch (e) {
    return errText(e);
  }
}

export async function netLogout(): Promise<void> {
  try {
    await authApi.logout();
  } catch {
    /* 尽力撤销，本地凭据无论如何都清除 */
  }
  wsManager.disconnect();
  voiceManager.teardown(); // 释放语音（麦克风/PeerConnection/音频元素）
  resetNetState();
  navigate.go("home");
}

/** 登录态失效（token 刷新失败）：清理状态并回首页。 */
function expireLogout(): void {
  wsManager.disconnect();
  voiceManager.teardown();
  if (useGameStore.getState().session) useGameStore.getState().goHome();
  resetNetState();
  navigate.go("home");
}

function resetNetState(): void {
  clearDemoUser();
  useSocialStore.setState({
    netOnline: false,
    user: null,
    friends: [],
    friendRequests: [],
    searchResults: [],
    room: null,
    invites: {},
    chat: [],
    chatDraft: "",
    chatOpen: false,
    unread: 0,
    micOn: false,
    incomingInvite: null,
    joinError: null,
    friendsOpen: false,
  });
}

/* ------------------------------------------------------------------ */
/* 好友                                                                */
/* ------------------------------------------------------------------ */

let friendsTimer: ReturnType<typeof setTimeout> | null = null;

/** 好友列表刷新（presence 变化会连续触发，做轻量防抖）。 */
function scheduleRefreshFriends(): void {
  if (!useSocialStore.getState().netOnline) return;
  if (friendsTimer) return;
  friendsTimer = setTimeout(() => {
    friendsTimer = null;
    void refreshFriends();
  }, 500);
}

export async function refreshFriends(): Promise<void> {
  if (!useSocialStore.getState().netOnline) return;
  try {
    const [{ friends }, { requests }] = await Promise.all([
      friendsApi.list(),
      friendsApi.requests(),
    ]);
    useSocialStore.setState({
      friends: friends.map(mapFriend),
      friendRequests: requests.map(mapRequest),
    });
  } catch {
    /* 网络抖动：保留旧列表，下次事件再刷新 */
  }
}

export async function netSearchUsers(q: string): Promise<void> {
  const query = q.trim();
  if (!query) {
    useSocialStore.setState({ searchResults: [], searching: false });
    return;
  }
  useSocialStore.setState({ searching: true });
  try {
    const { users } = await usersApi.search(query);
    useSocialStore.setState({ searchResults: users.map(mapSearched) });
  } catch (e) {
    useSocialStore.setState({ searchResults: [] });
    useSocialStore.setState({ searchError: errText(e) });
  } finally {
    useSocialStore.setState({ searching: false });
  }
}

export async function netSendFriendRequest(
  userId: string,
): Promise<string | null> {
  try {
    await friendsApi.send(userId);
    // 刷新搜索结果中的 relation
    const q = useSocialStore.getState().searchQuery;
    if (q) void netSearchUsers(q);
    return null;
  } catch (e) {
    return errText(e);
  }
}

export async function netRespondFriendRequest(
  requestId: number,
  accept: boolean,
): Promise<void> {
  try {
    await friendsApi.respond(requestId, accept);
  } catch {
    /* 失败保留申请，下次打开再处理 */
  }
  void refreshFriends();
}

/* ------------------------------------------------------------------ */
/* 房间                                                                */
/* ------------------------------------------------------------------ */

export async function netCreateRoom(): Promise<string | null> {
  try {
    const { room } = await roomsApi.create();
    applyRoomState(room, { navigate: true });
    return null;
  } catch (e) {
    return errText(e);
  }
}

export async function netJoinRoom(code: string): Promise<string | null> {
  const c = code.trim();
  if (!c) return "请输入房间号";
  try {
    const { room } = await roomsApi.join(c);
    applyRoomState(room, { navigate: true });
    return null;
  } catch (e) {
    return errText(e);
  }
}

export function netLeaveRoom(): void {
  wsManager.send({ type: "room:leave" });
  // 聊天属于房间：离开即清空（chat:history 为合并语义，需避免跨房间残留）
  useSocialStore.setState({
    room: null,
    invites: {},
    friendsOpen: false,
    micOn: false,
    chat: [],
    chatDraft: "",
    unread: 0,
  });
  voiceManager.syncRoom(null); // 释放语音连接与音频资源
}

/** 对局结束「返回首页」：退出房间 + 结束本地会话 + 回首页。 */
export function netExitToHome(): void {
  wsManager.send({ type: "room:leave" });
  voiceManager.syncRoom(null); // 游戏结束：释放语音资源
  useGameStore.getState().goHome();
  useSocialStore.setState({
    room: null,
    invites: {},
    chat: [],
    chatDraft: "",
    chatOpen: false,
    unread: 0,
    micOn: false,
  });
}

export function netToggleReady(): void {
  const room = useSocialStore.getState().room;
  const me = room?.players.find((p) => p.isMe);
  if (!me) return;
  wsManager.send({ type: "room:ready", ready: !me.isReady });
}

export function netInviteFriend(userId: string): void {
  wsManager.send({ type: "room:invite", userId: Number(userId) });
}

export function netStartGame(): void {
  wsManager.send({ type: "room:start" });
}

/** 响应房间邀请（接受后由服务器广播 room:state 接入房间）。 */
export function netRespondInvite(accept: boolean): void {
  const inv = useSocialStore.getState().incomingInvite;
  if (!inv) return;
  useSocialStore.setState({ incomingInvite: null });
  wsManager.send({
    type: "room:invite_respond",
    inviteId: inv.id,
    accept,
  });
}

/* ------------------------------------------------------------------ */
/* 聊天                                                                */
/* ------------------------------------------------------------------ */

export function netSendChat(text: string): void {
  // 服务器会向包括发送者在内的全员广播 chat:message，本地不回显
  wsManager.send({ type: "chat:send", text: text.slice(0, 200) });
}

/* ------------------------------------------------------------------ */
/* 语音                                                                */
/* ------------------------------------------------------------------ */

/**
 * 联机麦克风开关（真实 WebRTC 语音）。
 * 返回 null 表示成功；"mic-denied" 表示权限被拒（UI 需回滚开关状态）。
 */
export async function netToggleMic(on: boolean): Promise<string | null> {
  const err = await voiceManager.setMic(on);
  if (err) return err;
  useSocialStore
    .getState()
    .pushSystemChat(on ? "已开启麦克风" : "已关闭麦克风");
  return null;
}
