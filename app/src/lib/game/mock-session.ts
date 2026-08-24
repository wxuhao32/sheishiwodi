import {
  aiChooseVote,
  assignIdentities,
  speakingOrder,
  tallyVotes,
  winnerAfterElimination,
} from "./engine";
import { pickHint, pickWordPair } from "./words";
import {
  emptySnapshot,
  HUMAN_ID,
  type ClientMessage,
  type GameMode,
  type GameSession,
  type Pace,
  type PublicPlayer,
  type PublicSnapshot,
  type Role,
  type Screen,
  type ServerMessage,
  type SfxName,
  type WordPair,
} from "./types";

type RosterEntry = Pick<PublicPlayer, "id" | "name" | "avatar" | "isHuman">;

/** 本地模式：4 人共用一台设备，按「玩家 1~4」编号轮流操作 */
const LOCAL_ROSTER: RosterEntry[] = [
  { id: "p1", name: "玩家 1", avatar: "ning", isHuman: false },
  { id: "p2", name: "玩家 2", avatar: "lin", isHuman: false },
  { id: "p3", name: "玩家 3", avatar: "man", isHuman: false },
  { id: "p4", name: "玩家 4", avatar: "bei", isHuman: false },
];

/** 联机模式：每人一台设备（演示阶段其余 3 人由会话模拟为远程玩家） */
const ONLINE_ROSTER: RosterEntry[] = [
  { id: "p1", name: "阿宁", avatar: "ning", isHuman: true },
  { id: "p2", name: "林深", avatar: "lin", isHuman: false },
  { id: "p3", name: "小满", avatar: "man", isHuman: false },
  { id: "p4", name: "北川", avatar: "bei", isHuman: false },
];

type InternalPhase =
  | "lobby-join"
  | "lobby-ready"
  | "identity"
  | "speak"
  | "vote"
  | "tally"
  | "eliminate"
  | "gameover";

/** 每位玩家的发言限时（ms） */
const SPEAK_LIMIT_MS = 60_000;
/** 全员投票限时（ms） */
const VOTE_LIMIT_MS = 60_000;
/**
 * 身份牌亮出后的强制展示时长（ms）——由状态机严格控制：
 * - reveal 时记录 revealedAt，identity_done 若提前到达一律拒绝
 * - 服务器侧另有 10s 兜底定时器（客户端未确认也能自动流转）
 * - 不受演示快进 pace 影响：身份必须看满 10 秒
 */
const IDENTITY_REVEAL_MS = 10_000;

interface InternalState {
  phase: InternalPhase;
  players: PublicPlayer[];
  round: number;
  pair: WordPair | null;
  identities: Record<string, { role: Role; word: string }>;
  viewingIndex: number;
  revealed: boolean;
  /** 当前查看者亮牌的时刻（epoch ms）：10s 强制展示的计时起点 */
  revealedAt: number | null;
  speakQueue: string[];
  speakCursor: number;
  speeches: Record<string, string>;
  votes: Record<string, string>;
  voteCounts: Record<string, number> | null;
  eliminatedId: string | null;
  eliminatedRole: Role | null;
  winner: "civilian" | "undercover" | null;
  pendingWinner: "civilian" | "undercover" | null;
  /** 当前限时阶段（发言/投票）的截止 epoch ms；null = 无时限 */
  phaseDeadline: number | null;
}

function blankPlayers(mode: GameMode): PublicPlayer[] {
  const roster = mode === "local" ? LOCAL_ROSTER : ONLINE_ROSTER;
  return roster.map((p) => ({
    ...p,
    isReady: false,
    isAlive: true,
    joined: mode === "local" ? true : p.id === HUMAN_ID,
    hasSpoken: false,
    hasConfirmed: false,
    hasVoted: false,
    hasSeenIdentity: false,
  }));
}

/**
 * 模拟对局会话（服务器视角）。
 *
 * 两种模式的关键差异：
 * - local：同一设备。identity 阶段按 viewingIndex 轮流发牌（防偷看），
 *   speak / vote 阶段全部由本机轮流输入，没有自动代打。
 * - online：每人一台设备。identity 阶段只向本机玩家发牌，
 *   其余玩家的「已查看」状态由服务器延时模拟公开标记；
 *   speak / vote 由会话模拟远程玩家自动进行。
 *
 * 安全契约（接入真实后端时必须保持）：
 * snapshot 中的 revealedIdentity 只包含当前查看者/本机玩家的身份，
 * identities 仅在 gameover 复盘时下发，其余阶段恒为 null。
 */
export class MockGameSession implements GameSession {
  private listeners = new Set<(msg: ServerMessage) => void>();
  private timers: ReturnType<typeof setTimeout>[] = [];
  private pace: Pace;
  private mode: GameMode;
  /** 联机房间模式：跳过大厅流程，全员就位直接开局 */
  private autoStart: boolean;
  private state: InternalState;
  /** 发言轮次序号：防止已被手动流转的旧超时定时器误伤新发言者 */
  private speakTurnSeq = 0;
  /** 投票轮次序号：同上 */
  private voteSeq = 0;

  constructor(opts?: { pace?: Pace; mode?: GameMode; autoStart?: boolean }) {
    this.pace = opts?.pace ?? "calm";
    this.mode = opts?.mode ?? "local";
    this.autoStart = opts?.autoStart ?? false;
    this.state = this.freshLobby();
  }

  setPace(pace: Pace) {
    this.pace = pace;
  }

  connect() {
    this.clearTimers();
    this.state = this.freshLobby();

    if (this.mode === "local") {
      // 同一设备：4 位玩家直接就座并默认就绪，等待房主点开始
      this.state.players = this.state.players.map((p) => ({
        ...p,
        joined: true,
        isReady: true,
      }));
      this.state.phase = "lobby-ready";
      this.emit();
      this.sfx("join");
      return;
    }

    if (this.autoStart) {
      this.state.players = this.state.players.map((p) => ({
        ...p,
        joined: true,
        isReady: true,
      }));
      this.state.phase = "lobby-ready";
      this.emit();
      this.sfx("join");
      this.onStart();
      return;
    }
    this.emit();
    this.sfx("join");
    const others = this.state.players.filter((p) => !p.isHuman);
    others.forEach((p, i) => {
      this.wait(700 + i * 620, () => {
        if (this.state.phase !== "lobby-join") return;
        this.patchPlayer(p.id, { joined: true });
        this.sfx("join");
        this.emit();
        if (this.state.players.every((x) => x.joined)) {
          this.state.phase = "lobby-ready";
          this.emit();
          this.scheduleAiReady();
        }
      });
    });
  }

  disconnect() {
    this.clearTimers();
    this.listeners.clear();
  }

  subscribe(handler: (msg: ServerMessage) => void) {
    this.listeners.add(handler);
    handler({ type: "snapshot", payload: this.snapshot() });
    return () => this.listeners.delete(handler);
  }

  send(msg: ClientMessage) {
    switch (msg.type) {
      case "player_ready":
        this.onReady(HUMAN_ID);
        break;
      case "start_game":
        this.onStart();
        break;
      case "reveal_identity":
        this.onReveal();
        break;
      case "identity_done":
        this.onIdentityDone();
        break;
      case "submit_speech":
        this.onSpeech(this.actorId(), msg.text);
        break;
      case "confirm_speech":
        this.onConfirmSpeech(this.actorId());
        break;
      case "cast_vote":
        this.onVote(this.actorId(), msg.targetId);
        break;
      case "continue":
        this.onContinue();
        break;
      case "play_again":
        this.connect();
        break;
      case "leave":
        this.clearTimers();
        this.state = this.freshLobby();
        this.state.phase = "lobby-join";
        break;
      default:
        break;
    }
  }

  /** 当前在本机操作的玩家：local 为轮到的人，online 恒为本机玩家 */
  private actorId(): string {
    if (this.mode === "online") return HUMAN_ID;
    if (this.state.phase === "speak") {
      return this.state.speakQueue[this.state.speakCursor] ?? HUMAN_ID;
    }
    if (this.state.phase === "vote") {
      return this.currentVoterId() ?? HUMAN_ID;
    }
    return HUMAN_ID;
  }

  /** local 模式：投票阶段轮到本机操作的玩家（按座次、跳过已出局） */
  private currentVoterId(): string | null {
    return (
      this.state.players.find((p) => p.isAlive && !p.hasVoted)?.id ?? null
    );
  }

  private freshLobby(): InternalState {
    return {
      phase: "lobby-join",
      players: blankPlayers(this.mode),
      round: 0,
      pair: null,
      identities: {},
      viewingIndex: 0,
      revealed: false,
      revealedAt: null,
      speakQueue: [],
      speakCursor: 0,
      speeches: {},
      votes: {},
      voteCounts: null,
      eliminatedId: null,
      eliminatedRole: null,
      winner: null,
      pendingWinner: null,
      phaseDeadline: null,
    };
  }

  private scheduleAiReady() {
    const bots = this.state.players.filter((p) => !p.isHuman && p.joined);
    bots.forEach((p, i) => {
      this.wait(480 + i * 520, () => {
        if (this.state.phase !== "lobby-ready") return;
        this.onReady(p.id);
      });
    });
  }

  private onReady(id: string) {
    const p = this.state.players.find((x) => x.id === id);
    if (!p || !p.joined || p.isReady) return;
    this.patchPlayer(id, { isReady: true });
    this.sfx("ready");
    this.emit();
  }

  private onStart() {
    if (this.state.phase !== "lobby-ready") return;
    if (!this.state.players.every((p) => p.joined && p.isReady)) return;
    const pair = pickWordPair();
    const ids = this.state.players.map((p) => p.id);
    this.state.pair = pair;
    this.state.identities = assignIdentities(ids, pair);
    this.state.round = 1;
    this.state.phase = "identity";
    this.state.viewingIndex = 0;
    this.state.revealed = false;
    this.state.revealedAt = null;
    this.emit();

    if (this.mode === "online") {
      // 远程玩家在各自设备上查看身份：公开标记「已查看」（不含内容）
      const remote = this.state.players.filter((p) => p.id !== HUMAN_ID);
      remote.forEach((p, i) => {
        this.wait(1000 + i * 850, () => {
          if (this.state.phase !== "identity") return;
          this.patchPlayer(p.id, { hasSeenIdentity: true });
          this.emit();
          this.checkIdentityComplete();
        });
      });
    }
  }

  /**
   * 亮牌：只记录 revealedAt 并向当前查看者下发身份。
   * 注意：这里**不**标记 hasSeenIdentity ——「已查看」必须在
   * identity_done（10s 倒计时走完）后才生效。否则联机模式下
   * 远程玩家的定时标记会抢在本机 10s 结束前凑齐「全员已查看」
   * 而提前开局（正是上一版「身份牌一闪而过」的根因）。
   */
  private onReveal() {
    if (this.state.phase !== "identity") return;
    if (this.state.revealed) return;
    this.state.revealed = true;
    this.state.revealedAt = Date.now();
    this.sfx("flip");
    this.emit();
    // 状态机侧 10s 兜底：客户端倒计时失效/未发确认时也能自动流转
    const viewer = this.viewingId();
    this.waitReal(IDENTITY_REVEAL_MS, () => {
      if (this.state.phase !== "identity") return;
      if (this.viewingId() !== viewer || !this.state.revealed) return;
      if (this.identityDoneFor(viewer)) return; // 已被正常确认
      this.completeIdentityView(viewer);
    });
  }

  /** 身份查看阶段，服务器向其下发身份的玩家 */
  private viewingId(): string {
    if (this.mode === "online") return HUMAN_ID;
    return this.state.players[this.state.viewingIndex]?.id ?? HUMAN_ID;
  }

  private onIdentityDone() {
    if (this.state.phase !== "identity") return;
    const viewer = this.viewingId();
    if (!this.state.revealed) return;
    // 严格 10 秒守卫：亮牌未满 10s 的确认一律拒绝（防刷新/误触/动画提前触发）
    if (
      this.state.revealedAt != null &&
      Date.now() - this.state.revealedAt < IDENTITY_REVEAL_MS - 150
    ) {
      return;
    }
    this.completeIdentityView(viewer);
  }

  /** 该玩家是否已完成查看（用于兜底定时器判断是否需要代为完成） */
  private identityDoneFor(id: string): boolean {
    return Boolean(
      this.state.players.find((p) => p.id === id)?.hasSeenIdentity,
    );
  }

  /** 完成一位玩家的身份查看（10s 已满）：标记；本地模式换下一位查看者 */
  private completeIdentityView(id: string) {
    if (this.state.phase !== "identity") return;
    if (this.identityDoneFor(id)) return;
    this.patchPlayer(id, { hasSeenIdentity: true });
    if (this.mode === "local") {
      const nextIndex = this.state.players.findIndex((p) => !p.hasSeenIdentity);
      if (nextIndex >= 0) {
        this.state.viewingIndex = nextIndex;
        this.state.revealed = false;
        this.state.revealedAt = null;
        this.emit();
        return;
      }
    }
    this.emit();
    this.checkIdentityComplete();
  }

  private checkIdentityComplete() {
    if (this.state.phase !== "identity") return;
    if (this.state.players.every((p) => p.hasSeenIdentity)) {
      this.beginSpeakRound();
    }
  }

  private beginSpeakRound() {
    this.clearTimers();
    this.state.phase = "speak";
    this.state.speeches = {};
    this.state.votes = {};
    this.state.voteCounts = null;
    this.state.eliminatedId = null;
    this.state.eliminatedRole = null;
    this.state.players = this.state.players.map((p) => ({
      ...p,
      hasSpoken: false,
      hasConfirmed: false,
      hasVoted: false,
    }));
    this.state.speakQueue = speakingOrder(this.state.players);
    this.state.speakCursor = 0;
    this.startSpeakerTurn();
  }

  /**
   * 开始一位玩家的发言回合：
   * 设置 60s 截止时间（前端渲染倒计时）+ 服务器侧超时兜底
   * （超时自动结束发言并确认，游戏永不卡死）。
   */
  private startSpeakerTurn() {
    const id = this.state.speakQueue[this.state.speakCursor];
    if (!id) {
      this.wait(400, () => this.beginVote());
      return;
    }
    this.speakTurnSeq += 1;
    const seq = this.speakTurnSeq;
    this.state.phaseDeadline = Date.now() + this.limitMs(SPEAK_LIMIT_MS);
    this.emit();
    this.wait(SPEAK_LIMIT_MS + 400, () => {
      // 回合已被手动流转（确认/重开）则忽略旧定时器
      if (this.speakTurnSeq !== seq) return;
      this.onSpeakTimeout(id);
    });
    if (this.mode === "online") this.maybeAutoSpeak();
  }

  /** 演示快进模式下的限时换算（保持可演示性，最低 6s） */
  private limitMs(ms: number): number {
    return this.pace === "fast" ? Math.max(6_000, Math.round(ms * 0.42)) : ms;
  }

  private maybeAutoSpeak() {
    const id = this.state.speakQueue[this.state.speakCursor];
    if (!id) return;
    const player = this.state.players.find((p) => p.id === id);
    if (player && !player.isHuman) {
      this.wait(1400, () => {
        if (this.state.phase !== "speak") return;
        const ident = this.state.identities[id];
        const pair = this.state.pair;
        const text =
          ident && pair
            ? pickHint(pair, ident.role)
            : "这个词大家应该都不陌生。";
        this.onSpeech(id, text);
      });
    }
  }

  /** 玩家提交发言（提交后等待其点击「确认」才轮到下一位） */
  private onSpeech(id: string, text: string) {
    if (this.state.phase !== "speak") return;
    const current = this.state.speakQueue[this.state.speakCursor];
    if (current !== id) return;
    const p = this.state.players.find((x) => x.id === id);
    if (!p || p.hasSpoken) return;
    this.applySpeech(id, text.trim() || "（发言超时）");
    // 联机远程玩家在自己的设备上自动确认
    if (this.mode === "online" && !p.isHuman) {
      this.wait(900, () => this.applyConfirm(id));
    }
  }

  private applySpeech(id: string, text: string) {
    this.state.speeches[id] = text;
    this.patchPlayer(id, { hasSpoken: true });
    this.sfx("speak");
    this.emit();
  }

  /** 玩家点击「确认」：确认本轮发言，轮到下一位 */
  private onConfirmSpeech(id: string) {
    if (this.state.phase !== "speak") return;
    const current = this.state.speakQueue[this.state.speakCursor];
    if (current !== id) return;
    this.applyConfirm(id);
  }

  private applyConfirm(id: string) {
    if (this.state.phase !== "speak") return;
    const current = this.state.speakQueue[this.state.speakCursor];
    if (current !== id) return;
    const p = this.state.players.find((x) => x.id === id);
    if (!p || !p.hasSpoken || p.hasConfirmed) return;
    this.patchPlayer(id, { hasConfirmed: true });
    this.state.speakCursor += 1;
    this.emit();
    if (this.state.speakCursor >= this.state.speakQueue.length) {
      this.state.phaseDeadline = null;
      this.emit();
      this.wait(420, () => this.beginVote());
    } else {
      this.startSpeakerTurn();
    }
  }

  /** 发言超时兜底：自动结束该玩家发言并代为确认（防卡死） */
  private onSpeakTimeout(id: string) {
    if (this.state.phase !== "speak") return;
    const current = this.state.speakQueue[this.state.speakCursor];
    if (current !== id) return;
    const p = this.state.players.find((x) => x.id === id);
    if (!p) return;
    if (!p.hasSpoken) this.applySpeech(id, "（发言超时）");
    this.applyConfirm(id);
  }

  private beginVote() {
    this.clearTimers();
    this.state.phase = "vote";
    this.state.votes = {};
    this.state.players = this.state.players.map((p) => ({
      ...p,
      hasVoted: false,
    }));
    this.voteSeq += 1;
    const seq = this.voteSeq;
    this.state.phaseDeadline = Date.now() + this.limitMs(VOTE_LIMIT_MS);
    this.emit();
    // 超时：未投票玩家自动弃权，立即统计有效票
    this.wait(VOTE_LIMIT_MS + 400, () => {
      if (this.voteSeq !== seq || this.state.phase !== "vote") return;
      this.finishVotes();
    });
    if (this.mode === "online") this.scheduleAiVotes();
  }

  private scheduleAiVotes() {
    const bots = this.state.players.filter(
      (p) => p.isAlive && !p.isHuman && !p.hasVoted,
    );
    bots.forEach((p, i) => {
      this.wait(900 + i * 480, () => {
        if (this.state.phase !== "vote") return;
        const alive = this.state.players.filter((x) => x.isAlive).map((x) => x.id);
        const target = aiChooseVote(p.id, alive, this.state.identities);
        this.onVote(p.id, target);
      });
    });
  }

  private onVote(id: string, targetId: string) {
    if (this.state.phase !== "vote") return;
    const voter = this.state.players.find((p) => p.id === id);
    const target = this.state.players.find((p) => p.id === targetId);
    if (!voter?.isAlive || voter.hasVoted) return;
    if (!target?.isAlive || target.id === id) return;
    this.state.votes[id] = targetId;
    this.patchPlayer(id, { hasVoted: true });
    this.sfx("vote");
    this.emit();
    const alive = this.state.players.filter((p) => p.isAlive);
    if (alive.every((p) => p.hasVoted)) {
      this.wait(600, () => this.finishVotes());
    }
  }

  private finishVotes() {
    this.clearTimers();
    const aliveIds = this.state.players.filter((p) => p.isAlive).map((p) => p.id);
    const { counts, eliminatedId } = tallyVotes(this.state.votes, aliveIds);
    this.state.voteCounts = counts;
    this.state.eliminatedId = eliminatedId;
    this.state.eliminatedRole = eliminatedId
      ? (this.state.identities[eliminatedId]?.role ?? null)
      : null;
    this.state.pendingWinner = winnerAfterElimination(
      this.state.identities,
      aliveIds,
      eliminatedId,
    );
    this.state.phase = "tally";
    this.state.phaseDeadline = null;
    this.sfx("tally");
    this.emit();
  }

  private onContinue() {
    if (this.state.phase === "tally") {
      if (this.state.eliminatedId) {
        this.state.phase = "eliminate";
        this.sfx("eliminate");
        this.emit();
      } else {
        this.state.round += 1;
        this.beginSpeakRound();
      }
      return;
    }
    if (this.state.phase === "eliminate") {
      const id = this.state.eliminatedId;
      if (id) this.patchPlayer(id, { isAlive: false });
      if (this.state.pendingWinner) {
        this.state.winner = this.state.pendingWinner;
        this.state.phase = "gameover";
        this.sfx(this.state.winner === "civilian" ? "win" : "lose");
        this.emit();
      } else {
        this.state.round += 1;
        this.beginSpeakRound();
      }
    }
  }

  private patchPlayer(id: string, patch: Partial<PublicPlayer>) {
    this.state.players = this.state.players.map((p) =>
      p.id === id ? { ...p, ...patch } : p,
    );
  }

  private snapshot(): PublicSnapshot {
    const s = this.state;
    const viewing =
      this.mode === "online"
        ? (s.players.find((p) => p.id === HUMAN_ID) ?? null)
        : (s.players[s.viewingIndex] ?? null);
    const screen: Screen =
      s.phase === "lobby-join" || s.phase === "lobby-ready"
        ? "lobby"
        : s.phase === "identity"
          ? "identity"
          : s.phase === "speak"
            ? "play"
            : s.phase === "vote"
              ? "vote"
              : s.phase === "tally"
                ? "tally"
                : s.phase === "eliminate"
                  ? "eliminate"
                  : s.phase === "gameover"
                    ? "gameover"
                    : "home";

    // 服务器只向当前查看者/本机玩家下发这一份身份
    const revealedIdentity =
      s.phase === "identity" && s.revealed && viewing
        ? {
            playerId: viewing.id,
            role: s.identities[viewing.id]?.role ?? "civilian",
            word: s.identities[viewing.id]?.word ?? "",
          }
        : null;

    return {
      ...emptySnapshot,
      mode: this.mode,
      screen,
      myPlayerId: HUMAN_ID,
      players: s.players,
      round: s.round,
      currentPlayerId:
        s.phase === "speak"
          ? (s.speakQueue[s.speakCursor] ?? null)
          : s.phase === "identity"
            ? (viewing?.id ?? null)
            : null,
      currentVoterId:
        s.phase === "vote" && this.mode === "local"
          ? this.currentVoterId()
          : null,
      phaseDeadline: s.phaseDeadline,
      speeches: s.speeches,
      voteCounts: s.voteCounts,
      votes: s.phase === "tally" || s.phase === "eliminate" || s.phase === "gameover"
        ? s.votes
        : null,
      eliminatedId: s.eliminatedId,
      eliminatedRole: s.eliminatedRole,
      winner: s.winner,
      identities:
        s.phase === "gameover"
          ? Object.fromEntries(
              Object.entries(s.identities).map(([id, v]) => [id, v]),
            )
          : null,
      viewingPlayerId: s.phase === "identity" ? (viewing?.id ?? null) : null,
      revealedIdentity,
      civilianWord: s.phase === "gameover" ? (s.pair?.civilian ?? null) : null,
      undercoverWord: s.phase === "gameover" ? (s.pair?.undercover ?? null) : null,
      joinedCount: s.players.filter((p) => p.joined).length,
      aliveCount: s.players.filter((p) => p.isAlive).length,
    };
  }

  private emit() {
    const payload = this.snapshot();
    for (const h of this.listeners) h({ type: "snapshot", payload });
  }

  private sfx(name: SfxName) {
    for (const h of this.listeners) h({ type: "sfx", name });
  }

  private wait(ms: number, fn: () => void) {
    const factor = this.pace === "fast" ? 0.42 : 1;
    const t = setTimeout(fn, Math.max(80, ms * factor));
    this.timers.push(t);
  }

  /** 不受演示快进（pace）缩放的真实时长定时器：用于身份 10s 强制展示 */
  private waitReal(ms: number, fn: () => void) {
    const t = setTimeout(fn, ms);
    this.timers.push(t);
  }

  private clearTimers() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}
