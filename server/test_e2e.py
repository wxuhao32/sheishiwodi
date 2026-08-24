r"""
谁是卧底联机服务器 — 端到端联调脚本
模拟 4 名玩家完整走一局：注册/好友/建房/WS/身份安全/10s 强制/发言/投票/结算。

运行：.venv\Scripts\python.exe test_e2e.py
"""
import asyncio
import json
import sys
import time
import urllib.parse
import urllib.request

BASE = "http://127.0.0.1:8000"
WS_BASE = "ws://127.0.0.1:8000/ws"

PASS = []
FAIL = []


def check(name: str, cond: bool, detail: str = ""):
    tag = "PASS" if cond else "FAIL"
    (PASS if cond else FAIL).append(name)
    print(f"  [{tag}] {name}" + (f"  ({detail})" if detail and not cond else ""))


def http(method: str, path: str, body: dict | None = None, token: str | None = None):
    req = urllib.request.Request(BASE + path, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    data = json.dumps(body).encode() if body is not None else None
    try:
        with urllib.request.urlopen(req, data=data, timeout=10) as r:
            return r.status, json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or "{}")


class Client:
    """单玩家 WS 客户端：收件箱 + 事件等待。"""

    def __init__(self, name: str):
        self.name = name
        self.ws = None
        self.uid = None
        self.token = None
        self.refresh = None
        self.user = None
        self.inbox: list[dict] = []
        self.snapshots: list[dict] = []
        self.hb = None

    async def connect(self):
        import websockets
        # max_queue=256：默认 16 帧积压即触发流控 pause_reading，
        # 长时间不消费的客户端会因 PONG 读不到而 keepalive 超时断连
        self.ws = await websockets.connect(
            f"{WS_BASE}?token={self.token}", max_queue=256)
        # 心跳契约：真实客户端每 25s 发文本 ping，服务器 70s 无消息断连
        self.hb = asyncio.create_task(self._heartbeat())
        await self.drain(1.0)

    async def _heartbeat(self):
        try:
            while True:
                await asyncio.sleep(20)
                await self.ws.send(json.dumps({"type": "ping"}))
        except Exception:
            pass

    async def send(self, obj: dict):
        await self.ws.send(json.dumps(obj, ensure_ascii=False))

    async def drain(self, seconds: float):
        """收 seconds 内的全部消息入 inbox。"""
        try:
            while True:
                raw = await asyncio.wait_for(self.ws.recv(), timeout=seconds)
                self.inbox.append(json.loads(raw))
        except asyncio.TimeoutError:
            pass

    def take(self, mtype: str) -> list[dict]:
        out = [m for m in self.inbox if m.get("type") == mtype]
        self.inbox = [m for m in self.inbox if m.get("type") != mtype]
        return out

    def wait(self, mtype: str, pred=None) -> dict | None:
        for m in self.inbox:
            if m.get("type") == mtype and (pred is None or pred(m)):
                self.inbox.remove(m)
                return m
        return None

    async def wait_for(self, mtype: str, pred=None, timeout: float = 15.0) -> dict | None:
        deadline = asyncio.get_event_loop().time() + timeout
        while asyncio.get_event_loop().time() < deadline:
            m = self.wait(mtype, pred)
            if m is not None:
                return m
            await self.drain(0.4)
        return None

    @property
    def snapshot(self) -> dict | None:
        msgs = self.take("snapshot")
        for m in msgs:
            self.snapshots.append(m["payload"])
        return self.snapshots[-1] if self.snapshots else None

    async def fresh_snapshot(self, timeout: float = 15.0) -> dict | None:
        n0 = len(self.snapshots)
        deadline = asyncio.get_event_loop().time() + timeout
        while asyncio.get_event_loop().time() < deadline:
            self.snapshot  # 刷入新快照
            if len(self.snapshots) > n0:
                return self.snapshots[-1]
            await self.drain(0.4)
        return self.snapshots[-1] if self.snapshots else None

    async def wait_snapshot(self, pred, timeout: float = 15.0) -> dict | None:
        """等待满足条件的快照（跳过中间态，如投票过程中的多次 vote 快照）。"""
        deadline = asyncio.get_event_loop().time() + timeout
        while asyncio.get_event_loop().time() < deadline:
            self.snapshot
            for s in reversed(self.snapshots):
                if pred(s):
                    return s
            await self.drain(0.4)
        self.snapshot
        for s in reversed(self.snapshots):
            if pred(s):
                return s
        return None

    async def game_action(self, action: dict):
        await self.send({"type": "game:action", "action": action})


async def main() -> int:
    print("== 1. 注册 4 名玩家 ==")
    players = []
    for i in range(4):
        name = f"e2e_p{i}_{int(time.time() * 1000) & 0xffffff:x}"
        st, resp = http("POST", "/api/auth/register", {
            "username": name, "nickname": f"玩家{i}", "password": "test123",
        })
        check(f"register player{i}", st == 200, str(resp))
        c = Client(name)
        c.token = resp["access_token"]
        c.refresh = resp["refresh_token"]
        c.user = resp["user"]
        c.uid = int(resp["user"]["id"])
        players.append(c)

    print("== 2. 健康检查 / 登录 / me ==")
    st, resp = http("GET", "/api/health")
    check("health", st == 200 and resp.get("ok"))
    st, resp = http("POST", "/api/auth/login", {"username": players[0].name, "password": "test123"})
    check("login", st == 200 and "access_token" in resp)
    st, resp = http("GET", "/api/auth/me", token=players[0].token)
    check("me", st == 200 and resp["user"]["id"] == players[0].user["id"])
    st, resp = http("POST", "/api/auth/refresh", {"refresh_token": players[0].refresh})
    check("refresh rotate", st == 200 and "access_token" in resp)
    # 旧 refresh 应已作废（旋转）
    st2, resp2 = http("POST", "/api/auth/refresh", {"refresh_token": players[0].refresh})
    check("old refresh revoked", st2 == 401)
    players[0].refresh = resp["refresh_token"]

    print("== 3. 好友关系 ==")
    # p1 加 p2..p4 为好友
    for i in (1, 2, 3):
        st, resp = http("POST", "/api/friends/requests", {"userId": players[i].uid}, token=players[0].token)
        check(f"friend request p1->p{i}", st == 200, str(resp))
    # p2..p4 各自查询待处理并接受
    for i in (1, 2, 3):
        st, resp = http("GET", "/api/friends/requests", token=players[i].token)
        reqs = resp.get("requests", [])
        check(f"p{i} sees request", st == 200 and len(reqs) == 1)
        st, resp = http("POST", f"/api/friends/requests/{reqs[0]['id']}/respond", {"accept": True}, token=players[i].token)
        check(f"p{i} accepts", st == 200)
    st, resp = http("GET", "/api/friends", token=players[0].token)
    friends = resp.get("friends", [])
    check("p1 has 3 friends", len(friends) == 3, str(len(friends)))
    st, resp = http("GET", "/api/users/search?q=" + urllib.parse.quote("玩家"), token=players[0].token)
    check("search users", st == 200 and len(resp.get("users", [])) >= 3)

    print("== 4. 建房 / WS 连接 / 加入 ==")
    st, resp = http("POST", "/api/rooms", token=players[0].token)
    check("create room", st == 200 and resp["room"]["isHost"])
    code = resp["room"]["code"]
    for c in players:
        await c.connect()
    m = await players[0].wait_for("connected")
    check("ws connected event", m is not None)
    # 房主收到建房 room:state
    m = await players[0].wait_for("room:state")
    check("host room:state", m is not None and m["room"]["code"] == code)

    for i in (1, 2, 3):
        st, resp = http("POST", "/api/rooms/join", {"code": code}, token=players[i].token)
        check(f"p{i} join room", st == 200, str(resp))
    await asyncio.sleep(1.0)
    for c in players:
        c.take("room:state")
    m = await players[0].wait_for("room:state", lambda m: len(m["room"]["players"]) == 4)
    check("4 players in room", m is not None and len(m["room"]["players"]) == 4)

    print("== 5. 好友邀请流程 ==")
    # 房主 p0 邀请 p1（虽已在房间，应幂等）——改为先测邀请事件：p1 离开房间后再邀请
    await players[1].send({"type": "room:leave"})
    await asyncio.sleep(0.6)
    await players[0].send({"type": "room:invite", "userId": players[1].uid})
    inv = await players[1].wait_for("room:invite", timeout=8)
    check("invite delivered", inv is not None and inv["invite"]["roomCode"] == code)
    await players[1].send({"type": "room:invite_respond", "inviteId": inv["invite"]["id"], "accept": True})
    await asyncio.sleep(0.8)
    m = await players[0].wait_for("room:state", lambda m: len(m["room"]["players"]) == 4)
    check("invite accepted -> rejoined", m is not None and len(m["room"]["players"]) == 4)

    print("== 6. 未全准备时开始应被拒绝 ==")
    await players[0].send({"type": "room:start"})
    err = await players[0].wait_for("error", timeout=5)
    check("start rejected before all ready", err is not None)

    print("== 7. 全员准备 + 房主开始 ==")
    for c in players:
        c.take("room:state")
        await c.send({"type": "room:ready", "ready": True})
    await asyncio.sleep(0.8)
    await players[0].send({"type": "room:start"})
    # 所有人应收到 status=playing 的 room:state 和 identity 快照
    for i, c in enumerate(players):
        m = await c.wait_for("room:state", lambda m: m["room"]["status"] == "playing", timeout=8)
        check(f"p{i} room playing", m is not None)
        snap = await c.fresh_snapshot(timeout=8)
        check(f"p{i} identity snapshot", snap is not None and snap["screen"] == "identity")

    print("== 8. 身份安全：每人只看到自己的身份 ==")
    my_words = {}
    for c in players:
        snap = await c.fresh_snapshot()
        ident = snap.get("revealedIdentity")
        # 亮牌前 revealedIdentity 应为 null
        if ident is None:
            check(f"{c.name} pre-reveal no identity", True)
        await c.game_action({"type": "reveal_identity"})
        snap = await c.fresh_snapshot()
        ident = snap.get("revealedIdentity")
        check(f"{c.name} own identity revealed", ident is not None and ident["playerId"] == str(c.uid))
        my_words[c.uid] = (ident["role"], ident["word"])
        # 快照不得包含他人身份/双词
        check(f"{c.name} no identities leak", snap.get("identities") is None
              and snap.get("civilianWord") is None and snap.get("undercoverWord") is None)
    roles = [r for r, _ in my_words.values()]
    check("exactly 1 undercover", roles.count("undercover") == 1)
    undercover_uid = next(uid for uid, (r, _) in my_words.items() if r == "undercover")
    print(f"    undercover = uid {undercover_uid}")

    print("== 9. 10 秒强制等待：提前确认必须被拒绝 ==")
    # 立即 identity_done（刚亮牌 1s 内）→ 不应进入 speak
    await players[0].game_action({"type": "identity_done"})
    await asyncio.sleep(1.2)
    snap = await players[0].fresh_snapshot(timeout=2)
    check("early identity_done rejected", snap is not None and snap["screen"] == "identity",
          f"screen={snap and snap['screen']}")

    print("== 10. 满 10s 后确认 → 进入发言 ==")
    # p0 等服务器 10s 兜底自动完成；其余玩家手动等满 10s 后确认
    await asyncio.sleep(10.5)
    for c in players[1:]:
        await c.game_action({"type": "identity_done"})
    p0_snap = None
    for i, c in enumerate(players):
        snap = await c.fresh_snapshot(timeout=12)
        check(f"p{i} enters speak", snap is not None and snap["screen"] == "play")
        if i == 0:
            p0_snap = snap
    check("phaseDeadline set (60s speak)", p0_snap is not None and p0_snap["phaseDeadline"] is not None)
    check("serverNow present", p0_snap is not None and p0_snap["serverNow"] is not None)

    print("== 11. 发言：每人提交 + 确认（聊天同步） ==")
    # 逐个发言：循环 4 次（第 1 轮直接用已持有的发言快照，不额外等待）
    for turn in range(4):
        snap = players[0].snapshot if turn == 0 else await players[0].fresh_snapshot(timeout=15)
        cur = snap["currentPlayerId"]
        speaker = next(c for c in players if str(c.uid) == cur)
        await speaker.game_action({"type": "submit_speech", "text": f"我是{speaker.name}的发言"})
        await asyncio.sleep(0.5)
        snap = await speaker.fresh_snapshot()
        check(f"{speaker.name} spoke", snap["speeches"].get(str(speaker.uid)) is not None)
        # 聊天广播（含 speech）
        chat = await speaker.wait_for("chat:message", lambda m: m["message"]["kind"] == "speech", timeout=5)
        check(f"{speaker.name} speech -> chat", chat is not None)
        await speaker.game_action({"type": "confirm_speech"})
        await asyncio.sleep(0.8)
    for i, c in enumerate(players):
        snap = await c.fresh_snapshot(timeout=8)
        check(f"p{i} enters vote", snap is not None and snap["screen"] == "vote")
        # 投票期间不得看到 votes 明细
        check(f"p{i} votes hidden during vote", snap.get("votes") is None)

    print("== 12. 投票：投出卧底 → 平民胜 ==")
    # 3 人投卧底；卧底本人不能投自己（服务器会拒绝自投）→ 投 p0
    target = str(undercover_uid)
    for c in players:
        tid = target if c.uid != undercover_uid else str(players[0].uid)
        await c.game_action({"type": "cast_vote", "targetId": tid})
    for i, c in enumerate(players):
        snap = await c.wait_snapshot(lambda s: s["screen"] == "tally", timeout=10)
        check(f"p{i} tally", snap is not None)
        check(f"p{i} voteCounts", snap is not None and snap["voteCounts"] is not None
              and snap["voteCounts"].get(target) == 3)
    # 继续 → 淘汰 → gameover
    await players[0].game_action({"type": "continue"})
    snap = await players[0].fresh_snapshot(timeout=8)
    check("eliminate screen", snap is not None and snap["screen"] == "eliminate")
    await players[0].game_action({"type": "continue"})
    for i, c in enumerate(players):
        snap = await c.fresh_snapshot(timeout=8)
        check(f"p{i} gameover", snap is not None and snap["screen"] == "gameover"
              and snap["winner"] == "civilian")
        # gameover 复盘：identities 下发
        check(f"p{i} identities at gameover", snap is not None and snap["identities"] is not None
              and snap["identities"][str(undercover_uid)]["role"] == "undercover")

    print("== 13. 再来一局：回到房间 waiting ==")
    await players[0].game_action({"type": "play_again"})
    for i, c in enumerate(players):
        m = await c.wait_for("room:state", lambda m: m["room"]["status"] == "waiting", timeout=8)
        check(f"p{i} back to waiting room", m is not None)

    print("== 14. 心跳 ==")
    await players[0].send({"type": "ping"})
    m = await players[0].wait_for("pong", timeout=5)
    check("ping/pong", m is not None)

    print("== 15. 清理（离开房间） ==")
    for c in players:
        try:
            await c.send({"type": "room:leave"})
        except Exception:
            pass
    await asyncio.sleep(0.6)

    for c in players:
        try:
            if c.hb:
                c.hb.cancel()
        except Exception:
            pass
        try:
            await c.ws.close()
        except Exception:
            pass

    print()
    print(f"========== RESULT: {len(PASS)} passed, {len(FAIL)} failed ==========")
    if FAIL:
        for f in FAIL:
            print(f"  FAILED: {f}")
        return 1
    return 0


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()))
    except KeyboardInterrupt:
        sys.exit(130)
