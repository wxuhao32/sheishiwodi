r"""
谁是卧底联机服务器 — 语音信令专项测试
验证 voice:signal（WebRTC SDP/ICE 中继）与 voice:state（麦克风状态广播）。

运行：.venv\Scripts\python.exe test_voice_signal.py（需先启动服务器）
"""
import asyncio
import json
import time

from test_e2e import Client, check, http, FAIL, PASS


async def main() -> int:
    print("== 1. 注册 3 名玩家 ==")
    players: list[Client] = []
    for i in range(3):
        name = f"vc_p{i}_{int(time.time() * 1000) & 0xffffff:x}"
        st, resp = http("POST", "/api/auth/register", {
            "username": name, "nickname": f"语音{i}", "password": "test123",
        })
        check(f"register p{i}", st == 200, str(resp))
        c = Client(name)
        c.token = resp["access_token"]
        c.user = resp["user"]
        c.uid = int(resp["user"]["id"])
        players.append(c)

    print("== 2. 建房 + 全员连接 ==")
    st, resp = http("POST", "/api/rooms", token=players[0].token)
    check("create room", st == 200 and resp["room"]["isHost"])
    code = resp["room"]["code"]
    for c in players:
        await c.connect()
    for i in (1, 2):
        st, resp = http("POST", "/api/rooms/join", {"code": code}, token=players[i].token)
        check(f"p{i} join", st == 200, str(resp))
    await asyncio.sleep(0.8)
    for c in players:
        c.take("room:state")

    print("== 3. voice:signal 信令中继 ==")
    # p0 → p1 SDP offer
    await players[0].send({"type": "voice:signal", "to": players[1].uid, "data": {"kind": "offer", "sdp": "v=0 fake-offer"}})
    m = await players[1].wait_for("voice:signal", timeout=5)
    check("p1 receives offer", m is not None
          and m.get("from") == str(players[0].uid)
          and m.get("data", {}).get("kind") == "offer"
          and m.get("data", {}).get("sdp") == "v=0 fake-offer")
    # p1 → p0 SDP answer
    await players[1].send({"type": "voice:signal", "to": players[0].uid, "data": {"kind": "answer", "sdp": "v=0 fake-answer"}})
    m = await players[0].wait_for("voice:signal", timeout=5)
    check("p0 receives answer", m is not None
          and m.get("from") == str(players[1].uid)
          and m.get("data", {}).get("kind") == "answer")
    # p0 → p1 ICE candidate
    await players[0].send({"type": "voice:signal", "to": players[1].uid, "data": {"kind": "candidate", "candidate": {"candidate": "candidate:1 udp", "sdpMid": "0"}}})
    m = await players[1].wait_for("voice:signal", lambda m: m.get("data", {}).get("kind") == "candidate", timeout=5)
    check("p1 receives candidate", m is not None
          and m.get("data", {}).get("candidate", {}).get("candidate") == "candidate:1 udp")
    # 无关第三方 p2 不应收到任何信令
    stray = players[2].take("voice:signal")
    check("p2 receives nothing", len(stray) == 0, str(stray))

    print("== 4. voice:signal 异常防护 ==")
    # 不在房间内的目标
    await players[0].send({"type": "voice:signal", "to": 999999, "data": {"kind": "offer", "sdp": "x"}})
    m = await players[0].wait_for("error", timeout=5)
    check("invalid target rejected", m is not None and m.get("code") == "bad_request", str(m))
    # 非法 data
    await players[0].send({"type": "voice:signal", "to": players[1].uid, "data": "not-a-dict"})
    m = await players[0].wait_for("error", timeout=5)
    check("invalid data rejected", m is not None and m.get("code") == "bad_request", str(m))

    print("== 5. voice:state 麦克风状态广播 ==")
    await players[0].send({"type": "voice:state", "mic": True})
    m = await players[1].wait_for("voice:state", timeout=5)
    check("p1 sees p0 mic on", m is not None and m.get("from") == str(players[0].uid) and m.get("mic") is True)
    m = await players[2].wait_for("voice:state", timeout=5)
    check("p2 sees p0 mic on", m is not None and m.get("mic") is True)
    # 发送者自己不应收到
    await asyncio.sleep(0.3)
    stray = players[0].take("voice:state")
    check("sender not echoed", len(stray) == 0, str(stray))
    # 关麦广播
    await players[0].send({"type": "voice:state", "mic": False})
    m = await players[1].wait_for("voice:state", lambda m: m.get("mic") is False, timeout=5)
    check("p1 sees p0 mic off", m is not None)

    print("== 6. 离开房间后信令应被拒绝 ==")
    await players[2].send({"type": "room:leave"})
    await asyncio.sleep(0.3)
    await players[2].send({"type": "voice:signal", "to": players[0].uid, "data": {"kind": "offer", "sdp": "x"}})
    m = await players[2].wait_for("error", timeout=5)
    check("non-member rejected", m is not None and m.get("code") == "bad_request", str(m))

    print("== 7. 清理 ==")
    for c in players:
        await c.send({"type": "room:leave"})
        try:
            await c.ws.close()
        except Exception:
            pass

    print(f"\n========== RESULT: {len(PASS)} passed, {len(FAIL)} failed ==========")
    return 1 if FAIL else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
