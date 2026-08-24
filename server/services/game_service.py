"""
谁是卧底联机服务器 — 游戏权威状态机（服务端 = 唯一状态源）

与客户端 mock-session.ts 语义严格一致（同一套快照协议 PublicSnapshot），
关键安全与节奏契约：

1. 身份安全：snapshot 中的 revealedIdentity 只包含「请求者本人」的身份；
   identities / civilianWord / undercoverWord 仅在 gameover 复盘时下发。
   任何客户端永远拿不到其他玩家的身份。
2. 身份 10 秒强制展示：reveal_identity 记录 revealed_at；identity_done
   在不满 10s（-150ms 网络容差）时一律拒绝；服务器另有每玩家 10s 兜底
   定时器 + 身份阶段全局 60s 兜底（断线不卡死）。
3. 发言 60s：当前发言者超时自动「（发言超时）」并代为确认；
   全员确认完毕才进入投票。
4. 投票 60s：超时未投 = 弃权；平票不随机处理 —— eliminatedId 为 null，
   tally 界面明确展示平票，continue 后进入下一轮发言。
5. 阶段切换只由服务器驱动；客户端计时只负责视觉显示。

阶段流转（镜像客户端 InternalPhase）：
  identity → speak → vote → tally → eliminate → gameover
"""
import asyncio
import random
import time

import config
import db
import words
from ws_hub import hub

# ---------------- 常量 ----------------

IDENTITY_MS = config.IDENTITY_REVEAL_MS
IDENTITY_TOL = config.IDENTITY_REVEAL_TOLERANCE_MS
SPEAK_MS = config.SPEAK_LIMIT_MS
VOTE_MS = config.VOTE_LIMIT_MS
GRACE_MS = config.PHASE_GRACE_MS
# 身份阶段全局兜底：超过该时长仍未亮牌的玩家强制视为已查看（防断线卡死）
IDENTITY_GLOBAL_TIMEOUT_MS = 60_000


def now_ms() -> int:
    return int(time.time() * 1000)


class PlayerState:
    __slots__ = (
        "user_id", "name", "avatar", "is_ready", "is_alive",
        "has_spoken", "has_confirmed", "has_voted", "has_seen_identity",
    )

    def __init__(self, user_id: int, name: str, avatar: str, is_ready: bool):
        self.user_id = user_id
        self.name = name
        self.avatar = avatar
        self.is_ready = is_ready
        self.is_alive = True
        self.has_spoken = False
        self.has_confirmed = False
        self.has_voted = False
        self.has_seen_identity = False

    def public(self) -> dict:
        """PublicPlayer：全部为公开信息（不含身份）。"""
        return {
            "id": str(self.user_id),
            "name": self.name,
            "avatar": self.avatar,
            "isHuman": True,
            "isReady": self.is_ready,
            "isAlive": self.is_alive,
            "joined": True,
            "hasSpoken": self.has_spoken,
            "hasConfirmed": self.has_confirmed,
            "hasVoted": self.has_voted,
            "hasSeenIdentity": self.has_seen_identity,
        }


class GameSession:
    """一个房间内的一场对局（权威状态全部在服务器内存）。"""

    def __init__(
        self,
        room_id: int,
        players: list[PlayerState],
        send_to_user,          # async (user_id:int, message:dict) -> None
        on_game_over,          # () -> None（通知房间：对局结束，回到 waiting）
    ):
        self.room_id = room_id
        self.players = players
        self._send_to_user = send_to_user
        self._on_game_over = on_game_over

        self.phase = "identity"
        self.round = 1
        self.pair: dict | None = None
        self.identities: dict[int, dict] = {}       # user_id -> {role, word}（绝不整体下发）
        self.revealed: dict[int, bool] = {}
        self.revealed_at: dict[int, int] = {}

        self.speak_queue: list[int] = []
        self.speak_cursor = 0
        self.speeches: dict[int, str] = {}

        self.votes: dict[int, int] = {}
        self.vote_counts: dict[int, int] | None = None
        self.eliminated_id: int | None = None
        self.eliminated_role: str | None = None
        self.winner: str | None = None
        self.pending_winner: str | None = None

        self.phase_deadline: int | None = None
        self._speak_turn_seq = 0
        self._vote_seq = 0
        self._timers: list[asyncio.TimerHandle] = []
        self._db_game_id: int | None = None
        self._finished = False

    # ---------------- 工具 ----------------

    @property
    def member_ids(self) -> list[int]:
        return [p.user_id for p in self.players]

    def _player(self, uid: int) -> PlayerState | None:
        for p in self.players:
            if p.user_id == uid:
                return p
        return None

    def _alive_ids(self) -> list[int]:
        return [p.user_id for p in self.players if p.is_alive]

    def _later(self, ms: int, fn) -> None:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        self._timers.append(loop.call_later(ms / 1000, self._safe(fn)))

    @staticmethod
    def _safe(fn):
        def run():
            try:
                fn()
            except Exception as e:  # 定时器异常不致命
                print(f"[game] timer error: {e!r}")
        return run

    def _clear_timers(self) -> None:
        for t in self._timers:
            t.cancel()
        self._timers = []

    def _emit(self) -> None:
        """向每位成员下发「针对其本人」的快照（身份安全的核心）。"""
        for uid in self.member_ids:
            snap = self.snapshot_for(uid)
            hub.schedule(self._send_to_user(uid, {"type": "snapshot", "payload": snap}))

    def _sfx(self, name: str) -> None:
        for uid in self.member_ids:
            hub.schedule(self._send_to_user(uid, {"type": "sfx", "name": name}))

    def _chat_broadcast(self, user_id: int | None, text: str, kind: str) -> None:
        """发言/系统消息 → 聊天记录（落库 + 实时广播，由上层持久化回调处理）。"""
        hub.schedule(self._on_chat(user_id, text, kind))

    async def _on_chat(self, user_id: int | None, text: str, kind: str) -> None:
        row_id = persist_message(self.room_id, self._db_game_id, user_id, kind, text)
        sender = None
        if user_id is not None:
            p = self._player(user_id)
            if p:
                sender = {"id": str(user_id), "name": p.name, "avatar": p.avatar}
        for uid in self.member_ids:
            await self._send_to_user(uid, {
                "type": "chat:message",
                "message": {"id": row_id, "from": sender, "text": text, "kind": kind},
            })

    # ---------------- 开局 ----------------

    def start(self) -> None:
        """房主点击开始（已由房间层校验 4 人全就绪）。"""
        pair = words.pick_word_pair()
        self.pair = pair
        ids = self.member_ids
        undercover_uid = random.choice(ids)
        self.identities = {
            uid: (
                {"role": "undercover", "word": pair["undercover"]}
                if uid == undercover_uid
                else {"role": "civilian", "word": pair["civilian"]}
            )
            for uid in ids
        }
        self.phase = "identity"
        self.round = 1
        # 对局记录落库（身份仅存服务端 SQLite，供复盘）
        self._db_game_id = db.execute(
            "INSERT INTO games (room_id, status, rounds) VALUES (?, 'playing', 0)",
            (self.room_id,),
        )
        for uid, ident in self.identities.items():
            db.execute(
                "INSERT INTO game_players (game_id, user_id, role, word) VALUES (?,?,?,?)",
                (self._db_game_id, uid, ident["role"], ident["word"]),
            )
        self._sfx("join")
        self._emit()
        # 全局兜底：60s 后仍未亮牌的玩家强制视为已查看（断线/离线不卡死全场）
        self._later(IDENTITY_GLOBAL_TIMEOUT_MS, self._identity_global_backstop)

    def _identity_global_backstop(self) -> None:
        if self.phase != "identity":
            return
        for uid in self.member_ids:
            if not self._player(uid).has_seen_identity:  # type: ignore[union-attr]
                self._complete_identity_view(uid)
        self._check_identity_complete()

    # ---------------- 身份阶段（严格 10 秒） ----------------

    def on_reveal_identity(self, uid: int) -> None:
        if self.phase != "identity":
            return
        if self.revealed.get(uid):
            return
        self.revealed[uid] = True
        self.revealed_at[uid] = now_ms()
        self._sfx("flip")
        self._emit()  # 此刻该玩家的快照才会带 revealedIdentity（仅本人）
        # 每玩家 10s 兜底：客户端倒计时失效/未发确认也能自动流转
        self._later(IDENTITY_MS, lambda: self._identity_backstop(uid))

    def _identity_backstop(self, uid: int) -> None:
        if self.phase != "identity":
            return
        if not self.revealed.get(uid):
            return
        self._complete_identity_view(uid)

    def on_identity_done(self, uid: int) -> None:
        """客户端 10s 倒计时结束后的确认；不满 10s 一律拒绝。"""
        if self.phase != "identity":
            return
        if not self.revealed.get(uid):
            return
        revealed_at = self.revealed_at.get(uid)
        if revealed_at is not None and now_ms() - revealed_at < IDENTITY_MS - IDENTITY_TOL:
            return  # 严格 10 秒守卫：防点击/刷新/动画提前触发
        self._complete_identity_view(uid)

    def _complete_identity_view(self, uid: int) -> None:
        if self.phase != "identity":
            return
        p = self._player(uid)
        if p is None or p.has_seen_identity:
            return
        p.has_seen_identity = True
        self._emit()
        self._check_identity_complete()

    def _check_identity_complete(self) -> None:
        if self.phase != "identity":
            return
        if all(p.has_seen_identity for p in self.players):
            self._begin_speak_round()

    # ---------------- 发言阶段 ----------------

    def _begin_speak_round(self) -> None:
        self._clear_timers()
        self.phase = "speak"
        self.speeches = {}
        self.votes = {}
        self.vote_counts = None
        self.eliminated_id = None
        self.eliminated_role = None
        self.pending_winner = None
        for p in self.players:
            p.has_spoken = False
            p.has_confirmed = False
            p.has_voted = False
        self.speak_queue = [p.user_id for p in self.players if p.is_alive]
        self.speak_cursor = 0
        self._start_speaker_turn()

    def _start_speaker_turn(self) -> None:
        if self.speak_cursor >= len(self.speak_queue):
            self._later(400, self._begin_vote)
            return
        uid = self.speak_queue[self.speak_cursor]
        self._speak_turn_seq += 1
        seq = self._speak_turn_seq
        self.phase_deadline = now_ms() + SPEAK_MS
        self._emit()
        # 服务器侧超时兜底：60s 自动结束发言并代为确认（永不卡死）
        self._later(SPEAK_MS + GRACE_MS, lambda: self._speak_timeout(seq, uid))

    def _speak_timeout(self, seq: int, uid: int) -> None:
        if self._speak_turn_seq != seq or self.phase != "speak":
            return  # 回合已被手动流转，旧定时器作废
        p = self._player(uid)
        if p is None:
            return
        if not p.has_spoken:
            self._apply_speech(uid, "（发言超时）")
        self._apply_confirm(uid)

    def on_submit_speech(self, uid: int, text: str) -> None:
        if self.phase != "speak":
            return
        if self.speak_queue[self.speak_cursor] != uid:
            return  # 只有当前发言者可以提交
        p = self._player(uid)
        if p is None or p.has_spoken:
            return
        self._apply_speech(uid, (text or "").strip() or "（发言超时）")

    def _apply_speech(self, uid: int, text: str) -> None:
        self.speeches[uid] = text
        p = self._player(uid)
        if p:
            p.has_spoken = True
        self._sfx("speak")
        self._emit()
        # 发言永久写入聊天记录（所有客户端聊天窗 + 头像气泡双展示）
        self._chat_broadcast(uid, text, "speech")

    def on_confirm_speech(self, uid: int) -> None:
        if self.phase != "speak":
            return
        if self.speak_queue[self.speak_cursor] != uid:
            return
        self._apply_confirm(uid)

    def _apply_confirm(self, uid: int) -> None:
        if self.phase != "speak":
            return
        if self.speak_queue[self.speak_cursor] != uid:
            return
        p = self._player(uid)
        if p is None or not p.has_spoken or p.has_confirmed:
            return
        p.has_confirmed = True
        self.speak_cursor += 1
        self._emit()
        if self.speak_cursor >= len(self.speak_queue):
            # 四人全部确认 → 进入投票
            self.phase_deadline = None
            self._emit()
            self._later(420, self._begin_vote)
        else:
            self._start_speaker_turn()

    # ---------------- 投票阶段 ----------------

    def _begin_vote(self) -> None:
        self._clear_timers()
        self.phase = "vote"
        self.votes = {}
        for p in self.players:
            p.has_voted = False
        self._vote_seq += 1
        seq = self._vote_seq
        self.phase_deadline = now_ms() + VOTE_MS
        self._sfx("vote")
        self._emit()
        # 超时：未投票玩家自动弃权，立即统计有效票
        self._later(VOTE_MS + GRACE_MS, lambda: self._vote_timeout(seq))

    def _vote_timeout(self, seq: int) -> None:
        if self._vote_seq != seq or self.phase != "vote":
            return
        self._finish_votes()

    def on_cast_vote(self, uid: int, target_id: int) -> None:
        if self.phase != "vote":
            return
        voter = self._player(uid)
        target = self._player(target_id)
        if voter is None or not voter.is_alive or voter.has_voted:
            return
        if target is None or not target.is_alive or target.user_id == uid:
            return
        self.votes[uid] = target_id
        voter.has_voted = True
        self._sfx("vote")
        self._emit()
        if all(p.has_voted for p in self.players if p.is_alive):
            self._later(600, self._finish_votes)

    def _finish_votes(self) -> None:
        self._clear_timers()
        alive = self._alive_ids()
        counts = {uid: 0 for uid in alive}
        for target in self.votes.values():
            if target in counts:
                counts[target] += 1
        max_votes = max(counts.values()) if counts else 0
        tied = [uid for uid, c in counts.items() if c == max_votes]
        # 平票（含全员弃权）不淘汰任何人：eliminatedId=None，tally 明确展示平票
        eliminated_id = tied[0] if len(tied) == 1 and max_votes > 0 else None
        self.vote_counts = counts
        self.eliminated_id = eliminated_id
        self.eliminated_role = (
            self.identities[eliminated_id]["role"] if eliminated_id else None
        )
        self.pending_winner = self._winner_after_elimination(alive, eliminated_id)
        self.phase = "tally"
        self.phase_deadline = None
        if self._db_game_id:
            db.execute(
                "UPDATE games SET rounds=? WHERE id=?", (self.round, self._db_game_id)
            )
        self._sfx("tally")
        self._emit()

    def _winner_after_elimination(self, alive: list[int], eliminated_id: int | None):
        if eliminated_id is None:
            return None
        if self.identities[eliminated_id]["role"] == "undercover":
            return "civilian"
        remaining = [uid for uid in alive if uid != eliminated_id]
        undercover_alive = any(
            self.identities[uid]["role"] == "undercover" for uid in remaining
        )
        if undercover_alive and len(remaining) <= 2:
            return "undercover"
        return None

    # ---------------- 结算 / 继续 ----------------

    def on_continue(self, uid: int) -> None:
        if self.phase == "tally":
            if self.eliminated_id is not None:
                self.phase = "eliminate"
                self._sfx("eliminate")
                self._emit()
            else:
                # 平票 → 下一轮发言（明确规则，不随机处理）
                self.round += 1
                self._begin_speak_round()
            return
        if self.phase == "eliminate":
            eid = self.eliminated_id
            if eid is not None:
                p = self._player(eid)
                if p:
                    p.is_alive = False
                    if self._db_game_id:
                        db.execute(
                            "UPDATE game_players SET eliminated=1 WHERE game_id=? AND user_id=?",
                            (self._db_game_id, eid),
                        )
            if self.pending_winner:
                self.winner = self.pending_winner
                self.phase = "gameover"
                self._finish_game()
                self._sfx("win" if self.winner == "civilian" else "lose")
                self._emit()
            else:
                self.round += 1
                self._begin_speak_round()

    def _finish_game(self) -> None:
        if self._finished:
            return
        self._finished = True
        if self._db_game_id:
            db.execute(
                "UPDATE games SET status='finished', winner=?, ended_at=datetime('now','localtime') WHERE id=?",
                (self.winner, self._db_game_id),
            )
        self._chat_broadcast(
            None,
            "游戏结束：" + ("平民阵营胜利" if self.winner == "civilian" else "卧底阵营胜利"),
            "system",
        )

    def on_play_again(self, uid: int) -> None:
        """再来一局：销毁对局，房间回到 waiting（全员取消准备）。"""
        self._clear_timers()
        self._finished = True
        if self._db_game_id and self.winner is None:
            db.execute(
                "UPDATE games SET status='finished', ended_at=datetime('now','localtime') WHERE id=?",
                (self._db_game_id,),
            )
        self._on_game_over()

    def dispose(self) -> None:
        self._clear_timers()
        self._finished = True

    # ---------------- 客户端动作入口 ----------------

    def handle_action(self, uid: int, action: dict) -> None:
        """路由客户端 game:action（协议与客户端 ClientMessage 一致）。"""
        t = action.get("type")
        if t == "reveal_identity":
            self.on_reveal_identity(uid)
        elif t == "identity_done":
            self.on_identity_done(uid)
        elif t == "submit_speech":
            text = str(action.get("text") or "")
            self.on_submit_speech(uid, text[:200])
        elif t == "confirm_speech":
            self.on_confirm_speech(uid)
        elif t == "cast_vote":
            try:
                target = int(action.get("targetId"))
            except (TypeError, ValueError):
                return
            self.on_cast_vote(uid, target)
        elif t == "continue":
            self.on_continue(uid)
        elif t == "play_again":
            self.on_play_again(uid)
        # player_ready / start_game / leave 由房间层处理（room:* 消息）

    # ---------------- 快照（身份安全核心） ----------------

    def _screen(self) -> str:
        return {
            "identity": "identity",
            "speak": "play",
            "vote": "vote",
            "tally": "tally",
            "eliminate": "eliminate",
            "gameover": "gameover",
        }.get(self.phase, "lobby")

    def snapshot_for(self, uid: int) -> dict:
        """为指定玩家生成快照：myPlayerId/revealedIdentity 因人而异。"""
        me = self._player(uid)
        screen = self._screen()
        # 仅 identity 阶段、且本人已亮牌时下发本人身份
        revealed_identity = None
        if self.phase == "identity" and self.revealed.get(uid) and me:
            ident = self.identities.get(uid)
            if ident:
                revealed_identity = {
                    "playerId": str(uid),
                    "role": ident["role"],
                    "word": ident["word"],
                }
        # 仅 gameover 复盘时下发全部身份与双词
        identities = None
        civilian_word = None
        undercover_word = None
        if self.phase == "gameover":
            identities = {
                str(p.user_id): dict(self.identities[p.user_id]) for p in self.players
            }
            civilian_word = self.pair["civilian"] if self.pair else None
            undercover_word = self.pair["undercover"] if self.pair else None
        votes_view = None
        if self.phase in ("tally", "eliminate", "gameover"):
            votes_view = {str(k): str(v) for k, v in self.votes.items()}
        return {
            "mode": "online",
            "screen": screen,
            "myPlayerId": str(uid),
            "players": [p.public() for p in self.players],
            "round": self.round,
            "currentPlayerId": (
                str(self.speak_queue[self.speak_cursor])
                if self.phase == "speak" and self.speak_cursor < len(self.speak_queue)
                else (str(uid) if self.phase == "identity" else None)
            ),
            "currentVoterId": None,  # 联机模式：各自设备同时投票
            "phaseDeadline": self.phase_deadline,
            "serverNow": now_ms(),
            "speeches": {str(k): v for k, v in self.speeches.items()},
            "voteCounts": (
                {str(k): v for k, v in self.vote_counts.items()}
                if self.vote_counts is not None
                else None
            ),
            "votes": votes_view,
            "eliminatedId": str(self.eliminated_id) if self.eliminated_id else None,
            "eliminatedRole": self.eliminated_role,
            "winner": self.winner,
            "identities": identities,
            "viewingPlayerId": str(uid) if self.phase == "identity" else None,
            "revealedIdentity": revealed_identity,
            "civilianWord": civilian_word,
            "undercoverWord": undercover_word,
            "joinedCount": len(self.players),
            "aliveCount": len(self._alive_ids()),
        }


def persist_message(
    room_id: int, game_id: int | None, user_id: int | None, kind: str, text: str
) -> int:
    return db.execute(
        "INSERT INTO messages (room_id, game_id, user_id, kind, text) VALUES (?,?,?,?,?)",
        (room_id, game_id, user_id, kind, text[:500]),
    )
