"""
谁是卧底联机服务器 — WebSocket 服务层（统一事件路由）

业务模块不自行创建 WebSocket：全部实时消息经由本模块路由。
  客户端上行：ping / room:* / chat:send / game:action
  服务端下行：connected / pong / room:state / room:invite / snapshot / sfx /
              chat:message / chat:history / friends:update / error

game / room / chat 模块互不直接修改对方内部状态 ——
统一经 hub 单播 + room_manager 的房间级广播完成。
"""
import asyncio
import json
import logging
import time

from fastapi import WebSocket, WebSocketDisconnect

import config
import db
from services import auth_service, friend_service
from services.room_service import manager as room_manager
from ws_hub import CLOSE_UNAUTHORIZED, hub

log = logging.getLogger("ws_service")

HEARTBEAT_TIMEOUT = config.HEARTBEAT_TIMEOUT


async def _send(uid: int, msg: dict) -> None:
    await hub.send_to_user(uid, msg)


def _notify_friends_presence(uid: int) -> None:
    """在线状态变化 → 通知该用户的所有好友刷新列表。

    可能在 REST 线程池（加入房间等）触发 → 经 hub.schedule 线程安全调度。
    """
    for fid in friend_service.friend_ids(uid):
        hub.schedule(_send(fid, {"type": "friends:update"}))


def _on_presence(uid: int, online: bool) -> None:
    if online:
        room_manager.on_ws_connected(uid)
    else:
        room_manager.on_ws_disconnected(uid)
    _notify_friends_presence(uid)


def setup() -> None:
    """绑定房间层发送与好友在线通知（在应用启动时调用一次）。"""
    room_manager.bind_sender(_send)
    room_manager.bind_friends_notifier(_notify_friends_presence)
    hub.on_presence_change(_on_presence)


async def handle_ws(websocket: WebSocket) -> None:
    """/ws 业务端点：鉴权 → 注册 → 心跳保活 → 事件路由。"""
    token = (websocket.query_params.get("token") or "").strip()
    user = auth_service.user_from_access_token(token)
    if user is None:
        try:
            await websocket.accept()
            await websocket.send_text(json.dumps({
                "type": "error", "code": "unauthorized",
                "detail": "access_token 无效或已过期",
            }, ensure_ascii=False))
            await websocket.close(code=CLOSE_UNAUTHORIZED)
        except Exception:
            pass
        return

    await websocket.accept()
    uid = user["id"]
    await hub.register(uid, websocket)
    try:
        await websocket.send_text(json.dumps({
            "type": "connected",
            "user": {
                "id": str(uid), "uid6": user["uid6"],
                "name": user["nickname"], "avatar": user["avatar"],
            },
            "serverNow": int(time.time() * 1000),
        }, ensure_ascii=False))
        # 已在房间 → 立即补发房间状态（重连恢复）
        room = room_manager.room_of(uid)
        if room is not None:
            await _send(uid, {"type": "room:state", "room": room_manager.room_view(room, uid)})
            # 补发房间聊天历史：断线期间的消息落库于此恢复（客户端按 id 合并去重）
            room_manager.send_chat_history(room, uid)

        while True:
            try:
                raw = await asyncio.wait_for(
                    websocket.receive_text(), timeout=HEARTBEAT_TIMEOUT
                )
            except asyncio.TimeoutError:
                break  # 长时间无心跳 → 主动断开，客户端自动重连
            if not raw:
                continue
            try:
                obj = json.loads(raw)
            except Exception:
                obj = None
            if not isinstance(obj, dict):
                continue
            await _route(websocket, uid, user, obj)
    except WebSocketDisconnect:
        pass
    except Exception as e:
        log.debug("ws closed uid=%s err=%s", uid, e)
    finally:
        await hub.unregister(uid, websocket)


async def _route(websocket: WebSocket, uid: int, user: dict, obj: dict) -> None:
    t = obj.get("type")
    if t == "ping":
        await websocket.send_text(json.dumps({"type": "pong"}))
        return
    try:
        if t == "room:ready":
            room_manager.set_ready(uid, bool(obj.get("ready")))
        elif t == "room:start":
            room_manager.start_game(uid)
        elif t == "room:leave":
            room_manager.leave_room(uid)
        elif t == "room:invite":
            room_manager.invite(uid, int(obj.get("userId") or 0))
        elif t == "room:invite_respond":
            room_manager.respond_invite(uid, int(obj.get("inviteId") or 0), bool(obj.get("accept")))
        elif t == "chat:send":
            await _on_chat(uid, obj)
        elif t == "voice:signal":
            await _on_voice_signal(uid, obj)
        elif t == "voice:state":
            await _on_voice_state(uid, obj)
        elif t == "game:action":
            _on_game_action(uid, obj.get("action") or {})
        elif t == "game:sync":
            # 客户端绑定对局会话 / WS 重连后拉取当前快照（断线恢复）
            room = room_manager.room_of(uid)
            if room is not None and room.game is not None:
                await _send(uid, {
                    "type": "snapshot",
                    "payload": room.game.snapshot_for(uid),
                })
        else:
            await _send(uid, {"type": "error", "code": "unknown_type", "detail": str(t)})
    except ValueError as e:
        await _send(uid, {"type": "error", "code": "bad_request", "detail": str(e)})
    except Exception as e:
        log.warning("route error uid=%s type=%s err=%s", uid, t, e)
        await _send(uid, {"type": "error", "code": "internal", "detail": "服务器内部错误"})


async def _on_chat(uid: int, obj: dict) -> None:
    """房间内文字聊天：校验在房间内 → 落库 → 广播。"""
    room = room_manager.room_of(uid)
    if room is None:
        raise ValueError("不在房间中")
    p = room.player(uid)
    if p is None:
        raise ValueError("不在房间中")
    text = str(obj.get("text") or "").strip()
    if not text:
        return
    text = text[:200]
    row_id = db.execute(
        "INSERT INTO messages (room_id, game_id, user_id, kind, text) VALUES (?,?,?,'chat',?)",
        (room.id, room.game._db_game_id if room.game else None, uid, text),
    )
    msg = {
        "id": row_id,
        "from": {"id": str(uid), "name": p.name, "avatar": p.avatar},
        "text": text,
        "kind": "chat",
    }
    for player in room.players:
        await _send(player.user_id, {"type": "chat:message", "message": msg})


async def _on_voice_signal(uid: int, obj: dict) -> None:
    """WebRTC 信令中继：SDP Offer/Answer 与 ICE Candidate 仅在房间内转发。

    服务器不解析、不存储 SDP —— 实时音频由 WebRTC P2P 直连传输，
    WebSocket 只承担信令通道职责。
    """
    room = room_manager.room_of(uid)
    if room is None or room.player(uid) is None:
        raise ValueError("不在房间中")
    try:
        target = int(obj.get("to") or 0)
    except (TypeError, ValueError):
        raise ValueError("无效的信令目标")
    if target <= 0 or room.player(target) is None:
        raise ValueError("目标玩家不在房间中")
    data = obj.get("data")
    if not isinstance(data, dict):
        raise ValueError("无效的信令数据")
    await _send(target, {"type": "voice:signal", "from": str(uid), "data": data})


async def _on_voice_state(uid: int, obj: dict) -> None:
    """麦克风开/关状态广播（仅 UI 展示用；音频流由 WebRTC 自行传输）。"""
    room = room_manager.room_of(uid)
    if room is None or room.player(uid) is None:
        return
    mic = bool(obj.get("mic"))
    for player in room.players:
        if player.user_id != uid:
            await _send(player.user_id, {"type": "voice:state", "from": str(uid), "mic": mic})


def _on_game_action(uid: int, action: dict) -> None:
    room = room_manager.room_of(uid)
    if room is None or room.game is None:
        raise ValueError("当前没有进行中的对局")
    room.game.handle_action(uid, action)
