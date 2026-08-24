export type Role = "civilian" | "undercover";
export type Camp = Role;
export type AvatarId = "ning" | "lin" | "man" | "bei";
export type Pace = "calm" | "fast";

/**
 * 对局模式：
 * - local：同一设备，4 名玩家轮流查看身份后开局（发言/投票也在本机轮流）
 * - online：每人一台设备，服务器只向对应玩家下发其身份，
 *   客户端永远不持有其他玩家的身份
 */
export type GameMode = "local" | "online";

export type Screen =
  | "home"
  | "lobby"
  | "identity"
  | "play"
  | "vote"
  | "tally"
  | "eliminate"
  | "gameover";

export interface PublicPlayer {
  id: string;
  name: string;
  avatar: AvatarId;
  isHuman: boolean;
  isReady: boolean;
  isAlive: boolean;
  joined: boolean;
  hasSpoken: boolean;
  /** 该玩家已确认本轮发言（全员确认后才进入投票） */
  hasConfirmed: boolean;
  hasVoted: boolean;
  /** 公开状态：该玩家是否已查看自己的身份（不含身份内容本身） */
  hasSeenIdentity: boolean;
}

export interface IdentitySecret {
  playerId: string;
  role: Role;
  word: string;
}

export interface WordPair {
  id: string;
  civilian: string;
  undercover: string;
  hints: {
    civilian: string[];
    undercover: string[];
  };
}

export interface PublicSnapshot {
  /** 对局模式（本地同设备 / 联机各自设备），驱动身份查看与轮流逻辑 */
  mode: GameMode;
  screen: Screen;
  /**
   * 本机玩家的 id（真实联机时各客户端不同：服务器下发各自座位）。
   * mock 会话恒为 HUMAN_ID；UI 一律用它判断「是不是我」。
   */
  myPlayerId: string;
  players: PublicPlayer[];
  round: number;
  currentPlayerId: string | null;
  /** 本地模式下当前轮到投票的玩家（同一设备轮流投票）；联机为 null */
  currentVoterId: string | null;
  /**
   * 当前限时阶段的截止时间（epoch ms）：
   * speak = 当前发言者的 60s；vote = 全员投票的 60s；其余为 null。
   * 前端据此渲染倒计时；超时由会话端强制流转（发言自动结束并确认、
   * 未投票者视为弃权），不会永久卡住。
   */
  phaseDeadline: number | null;
  /**
   * 快照生成时刻的服务器时钟（epoch ms）。真实联机时客户端据此计算
   * 时钟偏移（offset = serverNow - Date.now()），把 phaseDeadline 换算
   * 到本机时钟后渲染，避免手机/电脑时钟不一致导致倒计时错乱。
   * mock 会话恒为 null（同机时钟，无需校准）。
   */
  serverNow: number | null;
  speeches: Record<string, string>;
  voteCounts: Record<string, number> | null;
  votes: Record<string, string> | null;
  eliminatedId: string | null;
  eliminatedRole: Role | null;
  winner: Camp | null;
  /** 仅 gameover 复盘时下发全部身份；其余阶段必须为 null */
  identities: Record<string, { role: Role; word: string }> | null;
  /** 身份查看阶段：local 为当前查看者，online 恒为本机玩家 */
  viewingPlayerId: string | null;
  /**
   * 服务器视角下发的单人身份（当前查看者/本机玩家）。
   * 客户端永远拿不到其他玩家的身份 —— 接入真实后端时
   * 必须保持该契约：身份由服务器针对玩家单独下发。
   */
  revealedIdentity: IdentitySecret | null;
  civilianWord: string | null;
  undercoverWord: string | null;
  joinedCount: number;
  aliveCount: number;
}

/**
 * Client → session. Swap MockGameSession for a WebSocket session later
 * without changing the UI — send the same messages.
 */
export type ClientMessage =
  | { type: "player_ready" }
  | { type: "start_game" }
  | { type: "reveal_identity" }
  | { type: "identity_done" }
  | { type: "submit_speech"; text: string }
  /** 发言提交后确认：全员确认完毕才进入投票阶段 */
  | { type: "confirm_speech" }
  | { type: "cast_vote"; targetId: string }
  | { type: "continue" }
  | { type: "play_again" }
  | { type: "leave" };

export type ServerMessage =
  | { type: "snapshot"; payload: PublicSnapshot }
  | { type: "sfx"; name: SfxName };

export type SfxName =
  | "join"
  | "ready"
  | "flip"
  | "speak"
  | "vote"
  | "tally"
  | "eliminate"
  | "win"
  | "lose"
  | "tap";

export interface GameSession {
  connect(): void;
  disconnect(): void;
  send(msg: ClientMessage): void;
  subscribe(handler: (msg: ServerMessage) => void): () => void;
  setPace(pace: Pace): void;
}

export const HUMAN_ID = "p1";

export const emptySnapshot: PublicSnapshot = {
  mode: "local",
  screen: "home",
  myPlayerId: HUMAN_ID,
  players: [],
  round: 0,
  currentPlayerId: null,
  currentVoterId: null,
  phaseDeadline: null,
  serverNow: null,
  speeches: {},
  voteCounts: null,
  votes: null,
  eliminatedId: null,
  eliminatedRole: null,
  winner: null,
  identities: null,
  viewingPlayerId: null,
  revealedIdentity: null,
  civilianWord: null,
  undercoverWord: null,
  joinedCount: 0,
  aliveCount: 0,
};
