"""
谁是卧底联机服务器 — 房间服务

房间实时权威状态在内存（RoomManager）；rooms/room_players 落库留档。
规则：
- 房间号 4 位（去易混淆字符），最多 4 人
- 「4 人都准备了」由服务器判断：房主发起 room:start 时校验
- 房主显式离开 → 移交给最早加入的成员；成员清空 → 房间关闭
- 邀请 60s 有效，过期自动视为拒绝；接受且房间未满才真正入座
"""
import asyncio
import random
import time

import config
import db
from ws_hub import hub

from .game_service import GameSession, PlayerState, persist_message

CODE_CHARS = config.ROOM_CODE_CHARS
CODE_LEN = config.ROOM_CODE_LEN
MAX_PLAYERS = config.ROOM_MAX_PLAYERS
INVITE_TTL = config.INVITE_TTL_SECONDS


class RoomPlayer:
    __slots__ = ("user_id", "uid6", "name", "avatar", "ready", "online", "seat")

    def __init__(self, user_id: int, name: str, avatar: str, seat: int, uid6: str = ""):
        self.user_id = user_id
        self.uid6 = uid6
        self.name = name
        self.avatar = avatar
        self.ready = False
        self.online = True
        self.seat = seat


class Invite:
    __slots__ = ("id", "room_code", "from_uid", "to_uid", "expires_at")

    def __init__(self, invite_id: int, room_code: str, from_uid: int, to_uid: int):
        self.id = invite_id
        self.room_code = room_code
        self.from_uid = from_uid
        self.to_uid = to_uid
        self.expires_at = time.time() + INVITE_TTL


class Room:
    def __init__(self, room_id: int, code: str, host_uid: int):
        self.id = room_id
        self.code = code
        self.host_uid = host_uid
        self.status = "waiting"          # waiting / playing
        self.players: list[RoomPlayer] = []
        self.game: GameSession | None = None
        self.invites: dict[int, Invite] = {}
        self.closed = False
        self._invite_seq = 0
        self._invite_timer: asyncio.TimerHandle | None = None

    def player(self, uid: int) -> RoomPlayer | None:
        for p in self.players:
            if p.user_id == uid:
                return p
        return None

    def next_invite_id(self) -> int:
        self._invite_seq += 1
        return self._invite_seq


class RoomManager:
    """全局房间注册表（单进程内存）。"""

    def __init__(self):
        self.rooms: dict[str, Room] = {}            # code -> Room
        self.user_room: dict[int, str] = {}         # user_id -> code
        self._send_to_user = None                    # async (uid, msg)
        self._notify_friends = None                  # (uid) -> None（在线状态变化）

    def bind_sender(self, send_to_user) -> None:
        self._send_to_user = send_to_user

    def bind_friends_notifier(self, notify_friends) -> None:
        self._notify_friends = notify_friends

    # ---------------- 发送辅助 ----------------

    async def _send(self, uid: int, msg: dict) -> None:
        if self._send_to_user is None:
            return
        try:
            await self._send_to_user(uid, msg)
        except Exception:
            pass  # 用户不在线：静默（重连后由快照/room:state 补齐）

    def _send_now(self, uid: int, msg: dict) -> None:
        """线程安全 fire-and-forget：REST 线程池 / 事件循环上下文均可调用。"""
        hub.schedule(self._send(uid, msg))

    def broadcast_room_state(self, room: Room) -> None:
        """向房间所有成员推送「针对其本人」的房间状态。"""
        for p in room.players:
            self._send_now(p.user_id, {
                "type": "room:state",
                "room": self.room_view(room, p.user_id),
            })

    def room_view(self, room: Room, uid: int) -> dict:
        me = room.player(uid)
        return {
            "code": room.code,
            "isHost": room.host_uid == uid,
            "status": room.status,
            "players": [
                {
                    "id": str(p.user_id),
                    "uid6": p.uid6,
                    "name": p.name,
                    "avatar": p.avatar,
                    "isHost": p.user_id == room.host_uid,
                    "isMe": p.user_id == uid,
                    "isReady": p.ready,
                    "online": p.online,
                }
                for p in sorted(room.players, key=lambda x: x.seat)
            ],
            # 房主视角的邀请状态（被邀请人收到独立的 room:invite 事件）
            "invites": (
                {str(i.to_uid): "sent" for i in room.invites.values()}
                if room.host_uid == uid
                else {}
            ),
            "myReady": bool(me.ready) if me else False,
        }

    def system_chat(self, room: Room, text: str) -> None:
        row_id = persist_message(room.id, None, None, "system", text)
        for p in room.players:
            self._send_now(p.user_id, {
                "type": "chat:message",
                "message": {"id": row_id, "from": None, "text": text, "kind": "system"},
            })

    def _name_of(self, uid: int) -> str:
        row = db.query_one("SELECT nickname FROM users WHERE id=?", (uid,))
        return row["nickname"] if row else f"用户{uid}"

    # ---------------- 房间生命周期 ----------------

    def create_room(self, user: dict) -> Room:
        uid = user["id"]
        # 已在房间里：先静默退出旧房间
        if uid in self.user_room:
            self.leave_room(uid, silent=True)
        for _ in range(50):
            code = "".join(random.choice(CODE_CHARS) for _ in range(CODE_LEN))
            if code not in self.rooms:
                break
        else:
            raise RuntimeError("无法生成空闲房间号")
        room_id = db.execute(
            "INSERT INTO rooms (code, host_user_id) VALUES (?,?)", (code, uid)
        )
        room = Room(room_id, code, uid)
        self.rooms[code] = room
        self._join(room, user, seat=0)
        self.system_chat(room, "房间已创建，邀请好友加入吧")
        self.broadcast_room_state(room)
        return room

    def join_room(self, user: dict, code: str) -> Room:
        uid = user["id"]
        room = self.rooms.get(code.upper())
        if room is None or room.closed:
            raise ValueError("房间不存在或已关闭")
        if uid in self.user_room:
            if self.user_room[uid] == room.code:
                return room  # 重复加入幂等
            self.leave_room(uid, silent=True)
        if room.status == "playing":
            raise ValueError("对局进行中，无法加入")
        if len(room.players) >= MAX_PLAYERS:
            raise ValueError("房间已满")
        self._join(room, user, seat=len(room.players))
        self.system_chat(room, f"{user['nickname']} 加入了房间")
        self.broadcast_room_state(room)
        self._notify(uid)
        return room

    def _join(self, room: Room, user: dict, seat: int) -> None:
        p = RoomPlayer(
            user["id"], user["nickname"], user.get("avatar") or "ning", seat,
            uid6=user.get("uid6") or "",
        )
        room.players.append(p)
        self.user_room[user["id"]] = room.code
        db.execute(
            "INSERT OR REPLACE INTO room_players (room_id, user_id, seat, ready) VALUES (?,?,?,0)",
            (room.id, user["id"], seat),
        )
        # 补发该房间历史聊天（重进房间可见之前的记录）
        self._send_now(user["id"], {"type": "room:state", "room": self.room_view(room, user["id"])})
        self.send_chat_history(room, user["id"])

    def send_chat_history(self, room: Room, uid: int) -> None:
        rows = db.query_all(
            "SELECT m.id, m.user_id, m.kind, m.text, u.nickname, u.avatar FROM messages m "
            "LEFT JOIN users u ON u.id = m.user_id WHERE m.room_id=? ORDER BY m.id ASC LIMIT 200",
            (room.id,),
        )
        messages = [
            {
                "id": r["id"],
                "from": (
                    {"id": str(r["user_id"]), "name": r["nickname"], "avatar": r["avatar"]}
                    if r["user_id"] is not None
                    else None
                ),
                "text": r["text"],
                "kind": r["kind"],
            }
            for r in rows
        ]
        self._send_now(uid, {"type": "chat:history", "messages": messages})

    def leave_room(self, uid: int, silent: bool = False) -> None:
        code = self.user_room.pop(uid, None)
        if code is None:
            return
        room = self.rooms.get(code)
        if room is None:
            return
        p = room.player(uid)
        room.players = [x for x in room.players if x.user_id != uid]
        db.execute("DELETE FROM room_players WHERE room_id=? AND user_id=?", (room.id, uid))
        # 撤销该用户相关的待处理邀请
        room.invites = {
            i_id: i for i_id, i in room.invites.items() if i.to_uid != uid and i.from_uid != uid
        }
        if not room.players:
            self._close_room(room)
            return
        if p and not silent:
            self.system_chat(room, f"{p.name} 离开了房间")
        if room.host_uid == uid:
            # 房主离开 → 移交给最早入座成员
            room.host_uid = min(room.players, key=lambda x: x.seat).user_id
            db.execute(
                "UPDATE rooms SET host_user_id=? WHERE id=?", (room.host_uid, room.id)
            )
            if not silent:
                self.system_chat(room, f"{self._name_of(room.host_uid)} 成为新房主")
        self.broadcast_room_state(room)
        self._notify(uid)

    def _close_room(self, room: Room) -> None:
        room.closed = True
        room.game.dispose() if room.game else None
        self.rooms.pop(room.code, None)
        for p in room.players:
            self.user_room.pop(p.user_id, None)
        db.execute(
            "UPDATE rooms SET status='closed', closed_at=datetime('now','localtime') WHERE id=?",
            (room.id,),
        )
        db.execute("DELETE FROM room_players WHERE room_id=?", (room.id,))

    # ---------------- 准备 / 开始 ----------------

    def set_ready(self, uid: int, ready: bool) -> None:
        room = self.room_of(uid)
        if room is None or room.status != "waiting":
            return
        p = room.player(uid)
        if p is None or p.ready == ready:
            return
        p.ready = ready
        db.execute(
            "UPDATE room_players SET ready=? WHERE room_id=? AND user_id=?",
            (1 if ready else 0, room.id, uid),
        )
        self.broadcast_room_state(room)

    def start_game(self, uid: int) -> None:
        room = self.room_of(uid)
        if room is None:
            raise ValueError("不在房间中")
        if room.host_uid != uid:
            raise ValueError("只有房主可以开始游戏")
        if room.status == "playing":
            return
        if not (
            len(room.players) == MAX_PLAYERS
            and all(p.ready for p in room.players)
        ):
            raise ValueError("需要 4 名玩家全部准备")
        room.status = "playing"
        room.invites.clear()
        db.execute("UPDATE rooms SET status='playing' WHERE id=?", (room.id,))
        players = [
            PlayerState(p.user_id, p.name, p.avatar, p.ready) for p in room.players
        ]
        game = GameSession(
            room.id,
            players,
            send_to_user=self._send,
            on_game_over=lambda: self._on_game_over(room),
        )
        room.game = game
        self.broadcast_room_state(room)   # status=playing：客户端进入对局视图
        game.start()

    def _on_game_over(self, room: Room) -> None:
        """对局结束（正常结束或再来一局）：回到 waiting，全员取消准备。"""
        if room.game:
            room.game.dispose()
        room.game = None
        room.status = "waiting"
        for p in room.players:
            p.ready = False
        db.execute(
            "UPDATE rooms SET status='waiting' WHERE id=?", (room.id,)
        )
        db.execute("UPDATE room_players SET ready=0 WHERE room_id=?", (room.id,))
        self.system_chat(room, "对局结束，回到房间。全员请重新准备")
        self.broadcast_room_state(room)

    # ---------------- 邀请 ----------------

    def invite(self, uid: int, friend_uid: int) -> None:
        room = self.room_of(uid)
        if room is None:
            raise ValueError("不在房间中")
        if room.host_uid != uid:
            raise ValueError("只有房主可以邀请好友")
        if room.status == "playing":
            raise ValueError("对局进行中")
        if len(room.players) >= MAX_PLAYERS:
            raise ValueError("房间已满")
        if friend_uid == uid:
            raise ValueError("不能邀请自己")
        if room.player(friend_uid) is not None:
            return  # 已在房间：幂等
        row = db.query_one(
            "SELECT 1 AS ok FROM friendships WHERE user_id=? AND friend_id=?",
            (uid, friend_uid),
        )
        if row is None:
            raise ValueError("只能邀请好友")
        if any(i.to_uid == friend_uid for i in room.invites.values()):
            return  # 已有 pending 邀请：幂等
        inv = Invite(room.next_invite_id(), room.code, uid, friend_uid)
        room.invites[inv.id] = inv
        self._schedule_invite_sweep(room)
        host = room.player(uid)
        self._send_now(friend_uid, {
            "type": "room:invite",
            "invite": {
                "id": inv.id,
                "roomCode": room.code,
                "from": (
                    {
                        "id": str(uid),
                        "uid6": host.uid6 if host else "",
                        "name": host.name if host else "?",
                        "avatar": host.avatar if host else "ning",
                    }
                ),
            },
        })
        self.broadcast_room_state(room)   # 房主端 invites 状态更新

    def _schedule_invite_sweep(self, room: Room) -> None:
        if room._invite_timer is not None:
            room._invite_timer.cancel()
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return

        def sweep():
            room._invite_timer = None
            now = time.time()
            expired = [i for i in room.invites.values() if i.expires_at <= now]
            for inv in expired:
                room.invites.pop(inv.id, None)
                self.system_chat(room, f"{self._name_of(inv.to_uid)} 未响应邀请（已过期）")
            self.broadcast_room_state(room)
            if room.invites:
                self._schedule_invite_sweep(room)

        room._invite_timer = loop.call_later(INVITE_TTL + 1, sweep)

    def respond_invite(self, uid: int, invite_id: int, accept: bool) -> None:
        room = self.room_of(uid)
        if room is not None:
            inv = room.invites.get(invite_id)
            if inv is not None and inv.to_uid == uid:
                room.invites.pop(invite_id, None)
                if accept:
                    self._accept_join(room, uid)
                else:
                    self.system_chat(room, f"{self._name_of(uid)} 拒绝了邀请")
                self.broadcast_room_state(room)
                return
        # 邀请已过期/房间已换：按房间号兜底查找
        if not accept:
            return
        for room in list(self.rooms.values()):
            inv = room.invites.get(invite_id)
            if inv and inv.to_uid == uid:
                room.invites.pop(invite_id, None)
                self._accept_join(room, uid)
                self.broadcast_room_state(room)
                return
        raise ValueError("邀请已过期或不存在")

    def _accept_join(self, room: Room, uid: int) -> None:
        if room.closed or room.status == "playing":
            raise ValueError("房间已不可加入")
        if len(room.players) >= MAX_PLAYERS:
            raise ValueError("房间已满")
        user = db.query_one(
            "SELECT id, uid6, username, nickname, avatar FROM users WHERE id=?", (uid,)
        )
        if user is None:
            raise ValueError("用户不存在")
        if uid in self.user_room and self.user_room[uid] != room.code:
            self.leave_room(uid, silent=True)
        if room.player(uid) is None:
            self._join(room, dict(user), seat=len(room.players))
        self.system_chat(room, f"{user['nickname']} 接受了邀请，加入了房间")
        self._notify(uid)

    # ---------------- 在线状态 ----------------

    def room_of(self, uid: int) -> Room | None:
        code = self.user_room.get(uid)
        return self.rooms.get(code) if code else None

    def on_ws_connected(self, uid: int) -> None:
        room = self.room_of(uid)
        if room is None:
            return
        p = room.player(uid)
        if p is not None and not p.online:
            p.online = True
            self.broadcast_room_state(room)

    def on_ws_disconnected(self, uid: int) -> None:
        room = self.room_of(uid)
        if room is None:
            return
        p = room.player(uid)
        if p is not None and p.online:
            p.online = False
            self.broadcast_room_state(room)
        # 若对局中该玩家是当前发言者：发言超时兜底已在 game_service 内，
        # 房间层无需额外处理（断线不卡死）。

    def _notify(self, uid: int) -> None:
        if self._notify_friends:
            try:
                self._notify_friends(uid)
            except Exception:
                pass


# 全局唯一实例（单进程部署）
manager = RoomManager()
