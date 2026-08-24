import { create } from "zustand";
import { useGameStore } from "@/lib/game/store";
import type { AvatarId } from "@/lib/game/types";
import { navigate, useNavigationStore } from "@/lib/navigation/store";
import { getServerUrl } from "@/lib/net/config";
import {
  CHAT_REPLIES,
  MOCK_FRIENDS,
  MOCK_HOST,
  MOCK_JOINER,
  MOCK_ROOMMATE,
  makeMockProfile,
} from "./data";
import * as online from "./online";
import type {
  ChatMessage,
  Friend,
  FriendRequest,
  FriendsOverlayMode,
  IncomingInvite,
  InviteState,
  RoomPlayer,
  RoomState,
  SearchedUser,
  UserProfile,
} from "./types";

const USER_KEY = "undercover-user-v1";

/* ------------------------------------------------------------------ */
/* 模拟定时器管理（离开房间/切页时清理，避免幽灵回调）                    */
/* ------------------------------------------------------------------ */

let timers: ReturnType<typeof setTimeout>[] = [];
let declinedOnce = new Set<string>();
let chatSeq = 0;

function wait(ms: number, fn: () => void) {
  timers.push(setTimeout(fn, ms));
}

function clearTimers() {
  for (const t of timers) clearTimeout(t);
  timers = [];
}

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function genRoomCode() {
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

function loadUser(): UserProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    if (!parsed.name) return null;
    return makeMockProfile(parsed.name);
  } catch {
    return null;
  }
}

function persistUser(user: UserProfile | null) {
  if (typeof window === "undefined") return;
  if (user) window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  else window.localStorage.removeItem(USER_KEY);
}

/** 清除演示账号残留（联机登录/登出时调用，避免下次启动还原演示用户）。 */
export function clearDemoUser() {
  persistUser(null);
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

/**
 * 联机社交状态（账号 / 好友 / 房间 / 聊天）。
 *
 * 页面跳转统一委托给 navigation store（单向依赖），
 * 本 store 只负责业务状态，不持有视图状态。
 *
 * netOnline = true 时所有动作走 online.ts（真实服务器）；
 * 否则走本地演示（mock）逻辑。
 */
interface SocialStore {
  user: UserProfile | null;
  /**
   * 真实联机模式：配置了服务器地址且使用真实后端时为 true。
   * 为 false 时所有社交/房间逻辑走本地演示（mock）。
   * 游戏内发言→聊天同步据此分流：真实联机由服务器广播 chat:message，
   * 演示模式由 useSpeechChatSync 本地补写。
   */
  netOnline: boolean;
  friends: Friend[];
  /** 收到的好友申请（待处理） */
  friendRequests: FriendRequest[];
  /** 用户搜索（browse 模式弹层内） */
  searchQuery: string;
  searchResults: SearchedUser[];
  searching: boolean;
  searchError: string | null;
  /** friendId -> 邀请状态 */
  invites: Record<string, InviteState>;
  room: RoomState | null;
  joinCode: string;
  joinError: string | null;
  friendsOpen: boolean;
  friendsMode: FriendsOverlayMode;
  /** 收到的房间邀请（联机） */
  incomingInvite: IncomingInvite | null;
  chat: ChatMessage[];
  chatDraft: string;
  chatOpen: boolean;
  unread: number;
  micOn: boolean;

  openAuth: (returnTo?: "home" | "mp-home") => void;
  /** 登录/注册成功后的公共收尾（持久化 + 按 authReturn 回跳） */
  finishAuth: (user: UserProfile) => void;
  login: (username: string, password: string) => Promise<string | null>;
  register: (
    username: string,
    nickname: string,
    password: string,
  ) => Promise<string | null>;
  logout: () => void;
  updateName: (name: string) => void;
  openProfile: () => void;
  /** 对局结束返回首页（联机 = 退出房间；演示 = 直接回首页） */
  exitGameToHome: () => void;

  openMpHome: () => void;
  backToHome: () => void;

  createRoom: () => void;
  setJoinCode: (code: string) => void;
  joinRoom: () => void;
  leaveRoom: () => void;
  toggleReady: () => void;
  inviteFriend: (id: string) => void;
  startRoomGame: () => void;

  openFriends: (mode?: FriendsOverlayMode) => void;
  closeFriends: () => void;
  refreshFriends: () => void;
  setSearchQuery: (q: string) => void;
  searchUsers: () => void;
  sendFriendRequest: (userId: string) => void;
  respondFriendRequest: (requestId: number, accept: boolean) => void;
  /** 响应收到的房间邀请（接受/拒绝） */
  respondIncomingInvite: (accept: boolean) => void;

  setChatDraft: (text: string) => void;
  toggleChat: (open?: boolean) => void;
  sendChat: () => void;
  toggleMic: () => void;
  pushSystemChat: (text: string) => void;
  /** 游戏内发言写入聊天记录（对局期间永久保留，供后续查看） */
  pushGameChat: (
    from: { name: string; avatar: AvatarId },
    text: string,
    mine: boolean,
  ) => void;
}

export const useSocialStore = create<SocialStore>((set, get) => ({
  user: loadUser(),
  netOnline: false,
  friends: MOCK_FRIENDS,
  friendRequests: [],
  searchQuery: "",
  searchResults: [],
  searching: false,
  searchError: null,
  invites: {},
  room: null,
  joinCode: "",
  joinError: null,
  friendsOpen: false,
  friendsMode: "browse",
  incomingInvite: null,
  chat: [],
  chatDraft: "",
  chatOpen: false,
  unread: 0,
  micOn: false,

  /* ------------------------------ 账号 ------------------------------ */

  openAuth(returnTo = "home") {
    navigate.openAuth(returnTo);
  },

  /** 登录/注册成功后的公共跳转：按 authReturn 回跳并复位 */
  finishAuth(user: UserProfile) {
    if (!get().netOnline) persistUser(user); // 联机模式凭据由 tokens.ts 管理
    const returnTo = useNavigationStore.getState().authReturn;
    set({ user });
    navigate.go(returnTo);
    useNavigationStore.setState({ authReturn: "home" });
  },

  async login(username, password) {
    if (getServerUrl()) return online.netLogin(username, password);
    if (!username.trim()) return "请输入用户名";
    if (!password) return "请输入密码";
    // 演示阶段：任意账号密码均可登录
    get().finishAuth(makeMockProfile(username.trim()));
    return null;
  },

  async register(username, nickname, password) {
    if (getServerUrl()) return online.netRegister(username, nickname, password);
    if (!username.trim()) return "请输入用户名";
    if (username.trim().length < 2) return "用户名至少 2 个字符";
    if (!password) return "请输入密码";
    if (password.length < 6) return "密码至少 6 位";
    // 演示阶段：注册即登录
    get().finishAuth(
      makeMockProfile((nickname.trim() || username.trim()).slice(0, 12)),
    );
    return null;
  },

  logout() {
    if (get().netOnline) {
      void online.netLogout();
      return;
    }
    persistUser(null);
    clearTimers();
    set({
      user: null,
      room: null,
      invites: {},
      chat: [],
      chatOpen: false,
      unread: 0,
      micOn: false,
    });
    navigate.go("home");
  },

  updateName(name) {
    const user = get().user;
    const next = name.trim();
    if (!user || !next || next === user.name) return;
    if (get().netOnline) return; // 联机暂无改名接口
    const updated = { ...user, name: next };
    persistUser(updated);
    set({ user: updated });
  },

  openProfile() {
    navigate.go("profile");
  },

  exitGameToHome() {
    if (get().netOnline) {
      online.netExitToHome();
      return;
    }
    useGameStore.getState().goHome();
  },

  /* ------------------------------ 导航 ------------------------------ */

  openMpHome() {
    set({ joinError: null });
    navigate.go("mp-home");
  },

  backToHome() {
    if (!get().netOnline) {
      clearTimers();
      set({ room: null, invites: {}, friendsOpen: false });
    } else {
      // 联机：保留房间状态（服务器仍持有），重连后可恢复
      set({ friendsOpen: false });
    }
    navigate.go("home");
  },

  /* ------------------------------ 房间 ------------------------------ */

  async createRoom() {
    if (get().netOnline) {
      const err = await online.netCreateRoom();
      if (err) set({ joinError: err });
      return;
    }
    clearTimers();
    declinedOnce = new Set();
    const user = get().user ?? makeMockProfile("游客");
    const me: RoomPlayer = {
      id: "me",
      name: user.name,
      avatar: user.avatar,
      isHost: true,
      isMe: true,
      isReady: false,
    };
    set({
      room: { code: genRoomCode(), isHost: true, players: [me] },
      invites: {},
    });
    navigate.go("room");
    get().pushSystemChat("房间已创建，邀请好友加入吧");
  },

  setJoinCode(code) {
    set({ joinCode: code.toUpperCase().slice(0, 6), joinError: null });
  },

  async joinRoom() {
    const code = get().joinCode.trim();
    if (!code) {
      set({ joinError: "请输入房间号" });
      return;
    }
    if (get().netOnline) {
      const err = await online.netJoinRoom(code);
      if (err) set({ joinError: err });
      return;
    }
    clearTimers();
    declinedOnce = new Set();
    const user = get().user ?? makeMockProfile("游客");
    const host: RoomPlayer = { ...MOCK_HOST, isHost: true, isMe: false, isReady: true };
    const roommate: RoomPlayer = { ...MOCK_ROOMMATE, isHost: false, isMe: false, isReady: true };
    const me: RoomPlayer = {
      id: "me",
      name: user.name,
      avatar: user.avatar,
      isHost: false,
      isMe: true,
      isReady: false,
    };
    set({
      room: { code, isHost: false, players: [host, roommate, me] },
      invites: {},
    });
    navigate.go("room");
    get().pushSystemChat(`已加入房间 ${code}`);
    // 模拟：片刻后北川主动加入房间
    wait(2800, () => {
      const room = get().room;
      if (!room || room.isHost || room.players.length >= 4) return;
      if (room.players.some((p) => p.id === MOCK_JOINER.id)) return;
      const joiner: RoomPlayer = { ...MOCK_JOINER, isHost: false, isMe: false, isReady: false };
      set({ room: { ...room, players: [...room.players, joiner] } });
      get().pushSystemChat("北川 加入了房间");
      wait(2200, () => {
        const r = get().room;
        if (!r || r.isHost) return;
        set({
          room: {
            ...r,
            players: r.players.map((p) =>
              p.id === MOCK_JOINER.id ? { ...p, isReady: true } : p,
            ),
          },
        });
        checkGuestAutoStart();
      });
    });
  },

  leaveRoom() {
    if (get().netOnline) {
      online.netLeaveRoom();
      navigate.go("mp-home");
      return;
    }
    clearTimers();
    set({ room: null, invites: {}, friendsOpen: false });
    navigate.go("mp-home");
  },

  toggleReady() {
    const room = get().room;
    if (!room) return;
    if (get().netOnline) {
      online.netToggleReady(); // 服务器广播 room:state 后更新
      return;
    }
    const players = room.players.map((p) =>
      p.isMe ? { ...p, isReady: !p.isReady } : p,
    );
    set({ room: { ...room, players } });
    checkGuestAutoStart();
  },

  inviteFriend(id) {
    const { room, friends, invites, netOnline } = get();
    if (!room || !room.isHost || room.players.length >= 4) return;
    if (room.players.some((p) => p.id === id)) return;
    const friend = friends.find((f) => f.id === id);
    if (!friend || friend.status === "offline") return;
    if (invites[id] === "sending" || invites[id] === "sent") return;

    if (netOnline) {
      online.netInviteFriend(id); // 邀请状态由服务器 room:state 下发
      return;
    }
    if (friend.status !== "online") return;

    set({ invites: { ...invites, [id]: "sending" } });
    wait(500, () => {
      set({ invites: { ...get().invites, [id]: "sent" } });
      // 模拟好友响应邀请
      wait(2000 + Math.random() * 1500, () => {
        const cur = get().room;
        if (!cur || !cur.isHost || cur.players.length >= 4) return;
        // 北川第一次被邀请时有几率拒绝，用于演示「邀请被拒」状态；重试必定成功
        const willDecline = id === MOCK_JOINER.id && !declinedOnce.has(id) && Math.random() < 0.3;
        if (willDecline) {
          declinedOnce.add(id);
          set({ invites: { ...get().invites, [id]: "declined" } });
          get().pushSystemChat(`${friend.name} 拒绝了邀请`);
          return;
        }
        set({ invites: { ...get().invites, [id]: "accepted" } });
        const joined: RoomPlayer = {
          id: friend.id,
          name: friend.name,
          avatar: friend.avatar,
          isHost: false,
          isMe: false,
          isReady: false,
        };
        set({ room: { ...cur, players: [...cur.players, joined] } });
        get().pushSystemChat(`${friend.name} 接受了邀请，加入了房间`);
        // 片刻后自动准备
        wait(1800 + Math.random() * 1600, () => {
          const r = get().room;
          if (!r || !r.isHost) return;
          set({
            room: {
              ...r,
              players: r.players.map((p) => (p.id === id ? { ...p, isReady: true } : p)),
            },
          });
        });
      });
    });
  },

  startRoomGame() {
    const room = get().room;
    if (!room) return;
    if (!(room.players.length === 4 && room.players.every((p) => p.isReady))) return;
    if (get().netOnline) {
      online.netStartGame(); // 进入对局由服务器 room:state(status=playing) 驱动
      return;
    }
    clearTimers();
    set({ room: null, invites: {}, friendsOpen: false, chatOpen: false });
    // 复用现有本地对局引擎直接开局（联机模式走 OnlineGameSession）。
    // 联机模式：每人一台设备，会话只向本机玩家下发身份。
    // openLobby 内部会 navigate.go("game")
    useGameStore.getState().openLobby({ autoStart: true, mode: "online" });
  },

  /* ------------------------------ 好友 ------------------------------ */

  openFriends(mode = "browse") {
    set({ friendsOpen: true, friendsMode: mode });
    if (get().netOnline) void online.refreshFriends();
  },

  closeFriends() {
    set({ friendsOpen: false });
  },

  refreshFriends() {
    if (get().netOnline) void online.refreshFriends();
  },

  setSearchQuery(q) {
    set({ searchQuery: q, searchError: null });
  },

  searchUsers() {
    if (get().netOnline) void online.netSearchUsers(get().searchQuery);
    else set({ searchResults: [] });
  },

  sendFriendRequest(userId) {
    if (!get().netOnline) return;
    void online.netSendFriendRequest(userId).then((err) => {
      if (err) set({ searchError: err });
    });
  },

  respondFriendRequest(requestId, accept) {
    if (!get().netOnline) return;
    void online.netRespondFriendRequest(requestId, accept);
  },

  respondIncomingInvite(accept) {
    if (!get().netOnline) return;
    online.netRespondInvite(accept);
  },

  /* --------------------------- 聊天 / 语音 --------------------------- */

  setChatDraft(text) {
    set({ chatDraft: text });
  },

  toggleChat(open) {
    const next = open ?? !get().chatOpen;
    set({ chatOpen: next, unread: next ? 0 : get().unread });
  },

  sendChat() {
    const { chatDraft, chat, user, netOnline } = get();
    const text = chatDraft.trim();
    if (!text) return;
    if (netOnline) {
      // 服务器广播 chat:message（含发送者），本地只清空输入
      set({ chatDraft: "" });
      online.netSendChat(text);
      return;
    }
    const me = user ?? makeMockProfile("游客");
    const mine: ChatMessage = {
      id: ++chatSeq,
      from: { name: me.name, avatar: me.avatar },
      text,
      mine: true,
    };
    set({ chat: [...chat, mine], chatDraft: "" });
    // 模拟队友回复
    if (Math.random() < 0.55) {
      const room = get().room;
      const gamePlayers = useGameStore.getState().players.filter((p) => !p.isHuman);
      const pool = room?.players.filter((p) => !p.isMe) ?? gamePlayers;
      const buddy = pool[Math.floor(Math.random() * pool.length)] ?? MOCK_HOST;
      wait(1200 + Math.random() * 1400, () => {
        const reply: ChatMessage = {
          id: ++chatSeq,
          from: { name: buddy.name, avatar: buddy.avatar },
          text: CHAT_REPLIES[Math.floor(Math.random() * CHAT_REPLIES.length)],
          mine: false,
        };
        const s = get();
        set({
          chat: [...s.chat, reply],
          unread: s.chatOpen ? s.unread : s.unread + 1,
        });
      });
    }
  },

  toggleMic() {
    const micOn = !get().micOn;
    if (get().netOnline) {
      // 联机：真实 WebRTC 语音。先亮 UI 再等结果，权限被拒时回滚
      set({ micOn });
      void online.netToggleMic(micOn).then((err) => {
        if (err) set({ micOn: false });
      });
      return;
    }
    set({ micOn });
    get().pushSystemChat(micOn ? "已加入语音频道（演示）" : "已退出语音频道");
  },

  pushSystemChat(text) {
    const chat = get().chat;
    set({ chat: [...chat, { id: ++chatSeq, from: null, text, mine: false }] });
  },

  /** 游戏内发言写入聊天记录（对局期间永久保留，供后续查看） */
  pushGameChat(
    from: { name: string; avatar: AvatarId },
    text: string,
    mine: boolean,
  ) {
    const s = get();
    set({
      chat: [...s.chat, { id: ++chatSeq, from, text, mine }],
      unread: s.chatOpen ? s.unread : s.unread + 1,
    });
  },
}));

/**
 * 客人视角下全员准备就绪 → 房主自动开局。
 * （房主视角由「开始游戏」按钮手动触发）
 */
function checkGuestAutoStart() {
  wait(1600, () => {
    const room = useSocialStore.getState().room;
    if (!room || room.isHost) return;
    if (room.players.length === 4 && room.players.every((p) => p.isReady)) {
      useSocialStore.getState().startRoomGame();
    }
  });
}
