"""
谁是卧底联机服务器 — WebSocket 连接中心
（参考 Vocabulary-APP ws_hub 的设计，针对本游戏简化）

1. 鉴权：连接时携带 ?token=<access_token>（WebView JS 无法自定义 WS 头）。
2. 连接注册表：user_id -> set[WebSocket]，支持多设备同时在线。
3. 心跳：客户端每 25s 发 {"type":"ping"}，服务端回 {"type":"pong"}；
   70s 收不到任何消息则关闭（客户端自动重连兜底）。
4. 在线状态：注册/注销时通知房间层与好友（friends:update）。
"""
import asyncio
import json
import logging

log = logging.getLogger("ws_hub")

CLOSE_UNAUTHORIZED = 4401


class ConnectionHub:
    """用户在线连接注册表 + 单播推送（单进程内存结构）。"""

    def __init__(self):
        self._conns: dict[int, set] = {}
        self._lock = asyncio.Lock()
        self._presence_listeners: list = []   # [(user_id, online: bool) -> None]
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        """记录主事件循环：REST 线程池中的推送经由它调度回异步上下文。"""
        if loop is not None:
            self._loop = loop

    def schedule(self, coro) -> None:
        """线程安全地把协程调度到主事件循环（无循环时安全空操作）。"""
        if self._loop is None:
            return
        try:
            asyncio.run_coroutine_threadsafe(coro, self._loop)
        except Exception as e:
            log.warning("schedule fail: %s", e)

    def on_presence_change(self, callback) -> None:
        self._presence_listeners.append(callback)

    async def register(self, user_id: int, ws) -> None:
        first = user_id not in self._conns or not self._conns[user_id]
        async with self._lock:
            self._conns.setdefault(user_id, set()).add(ws)
        if first:
            self._fire_presence(user_id, True)

    async def unregister(self, user_id: int, ws) -> None:
        async with self._lock:
            s = self._conns.get(user_id)
            if s:
                s.discard(ws)
                if not s:
                    self._conns.pop(user_id, None)
        if not self._conns.get(user_id):
            self._fire_presence(user_id, False)

    def _fire_presence(self, user_id: int, online: bool) -> None:
        for cb in self._presence_listeners:
            try:
                cb(user_id, online)
            except Exception as e:
                log.warning("presence listener error uid=%s err=%s", user_id, e)

    async def send_to_user(self, user_id: int, payload: dict) -> bool:
        """推送给该用户全部在线连接。任一连接成功即返回 True。"""
        async with self._lock:
            conns = list(self._conns.get(user_id, ()))
        ok = False
        for ws in conns:
            try:
                await ws.send_text(json.dumps(payload, ensure_ascii=False))
                ok = True
            except Exception:
                pass
        return ok

    def online(self, user_id: int) -> bool:
        return bool(self._conns.get(user_id))

    def online_ids(self) -> set[int]:
        return set(self._conns.keys())


# 全局唯一实例（单进程部署）
hub = ConnectionHub()
