r"""
谁是卧底联机服务器 — 四人真实联机全流程综合测试

覆盖：
  A. 注册/登录/uid6/好友（API 延迟测量）
  B. 建房/邀请/加入 + 准备状态并发压力（快速 toggle × 32）
  C. 完整对局 1：身份安全审计 / 10s 强制 / 发言顺序 / 抢话拒绝 /
     聊天同步 / 投票 / 结算（正常投票路线，≤2 轮必结束）
  D. 完整对局 2：平票分支 → 断线（WS 关闭）→ 其他人看到 offline →
     60s 投票超时自动弃权 → 重连恢复（room:state + game:sync 快照）
  E. 再来一局：房间回 waiting、全员取消准备
  F. 聊天压力：50 条快速发送 → 到达/顺序/去重/延迟
  G. 语音信令压力：voice:state ×10 + voice:signal ×40 顺序中继
  H. WS 稳定性：全程单连接、ping/pong、错误计数
  I. 身份安全全量审计：所有快照 revealedIdentity 只含本人
  J. 性能统计：API/聊天/准备广播/快照延迟 + 服务器 CPU/内存采样

运行：.venv\Scripts\python.exe test_full_flow.py（需先启动服务器）
"""
import asyncio
import statistics
import time

from test_e2e import Client, check, http, FAIL, PASS

# ---------------- 延迟统计 ----------------
LAT: dict[str, list[float]] = {"api": [], "chat": [], "ready": [], "snapshot": []}


def timed_http(method, path, body=None, token=None):
    t0 = time.perf_counter()
    st, resp = http(method, path, body, token)
    LAT["api"].append((time.perf_counter() - t0) * 1000)
    return st, resp


def lat_report():
    print("\n---------- 延迟统计（ms） ----------")
    for k, v in LAT.items():
        if not v:
            continue
        v2 = sorted(v)
        p95 = v2[min(len(v2) - 1, int(len(v2) * 0.95))]
        print(f"  {k:9s} n={len(v):3d}  avg={statistics.mean(v):7.1f}  "
              f"p95={p95:7.1f}  max={max(v):7.1f}")


# ---------------- 服务器资源采样（可选 psutil） ----------------
class ResSampler:
    def __init__(self):
        self.samples = []
        self._proc = None
        self._task = None

    def start(self, server_pid: int):
        try:
            import psutil
            self._proc = psutil.Process(server_pid)
        except Exception:
            return

        async def loop():
            self._proc.cpu_percent(interval=None)
            while True:
                try:
                    await asyncio.sleep(1)
                    self.samples.append(
                        (self._proc.cpu_percent(interval=None),
                         self._proc.memory_info().rss / 1e6)
                    )
                except Exception:
                    return

        self._task = asyncio.get_event_loop().create_task(loop())

    def report(self):
        if not self.samples:
            print("  （未找到服务器进程或 psutil 不可用，跳过资源统计）")
            return
        cpus = [s[0] for s in self.samples]
        mems = [s[1] for s in self.samples]
        print(f"  服务器 CPU avg={statistics.mean(cpus):.1f}% max={max(cpus):.1f}%  "
              f"内存 avg={statistics.mean(mems):.0f}MB max={max(mems):.0f}MB")


# ---------------- 工具 ----------------

def pull_chat(c: Client):
    """收取聊天消息入持久日志（用于全局去重和顺序校验）。"""
    if not hasattr(c, "chat_log"):
        c.chat_log = []  # type: ignore[attr-defined]
    for m in c.take("chat:message"):
        msg = m["message"]
        c.chat_log.append((msg["id"], msg["from"]["id"] if msg["from"] else None,
                           msg["text"], msg.get("kind")))  # type: ignore[attr-defined]


async def wait_chat(c: Client, pred, timeout: float = 5.0):
    """等待满足条件的聊天记录。所有 chat:message 统一经 chat_log 记账，
    避免 wait_for 直接消费 inbox 导致各端日志分叉。"""
    deadline = asyncio.get_event_loop().time() + timeout
    while True:
        pull_chat(c)
        for rec in getattr(c, "chat_log", []):
            if pred(rec):
                return rec
        if asyncio.get_event_loop().time() >= deadline:
            return None
        await c.drain(0.15)


def merge_history(c: Client, messages: list):
    """把 chat:history 补发的消息合并进 chat_log（按 id 去重排序），
    与真实客户端 chat:history 的合并语义一致。"""
    if not hasattr(c, "chat_log"):
        c.chat_log = []  # type: ignore[attr-defined]
    for msg in messages:
        rec = (msg["id"], msg["from"]["id"] if msg["from"] else None,
               msg["text"], msg.get("kind"))
        if not any(x[0] == rec[0] for x in c.chat_log):
            c.chat_log.append(rec)
    c.chat_log.sort(key=lambda x: x[0])


async def drain_all(players, seconds: float):
    await asyncio.gather(*(c.drain(seconds) for c in players))


async def wait_new_snapshot(c: Client, pred, timeout: float = 8.0):
    """等待「新到达」且满足条件的快照（跳过历史快照，防轮次污染）。"""
    n0 = len(c.snapshots)
    deadline = asyncio.get_event_loop().time() + timeout
    while asyncio.get_event_loop().time() < deadline:
        c.snapshot  # 把 inbox 中新到的 snapshot 刷入 c.snapshots
        for s in c.snapshots[n0:]:
            if pred(s):
                return s
        await c.drain(0.3)
    return None


async def wait_screen_new(c: Client, screen: str, timeout: float = 8.0):
    return await wait_new_snapshot(c, lambda s: s.get("screen") == screen, timeout)


def audit_snapshots(c: Client, tag: str):
    """全量审计某客户端收到过的所有快照：身份只能属于本人。"""
    for s in c.snapshots:
        ri = s.get("revealedIdentity")
        if ri is not None and ri.get("playerId") != s.get("myPlayerId"):
            check(f"[{tag}] 身份泄漏", False, f"{ri} != my {s.get('myPlayerId')}")
            return
        if s.get("screen") != "gameover" and s.get("identities") is not None:
            check(f"[{tag}] 非结算阶段下发全员身份", False, str(s.get("identities")))
            return
    check(f"[{tag}] 快照身份安全（{len(c.snapshots)} 份）", True)


def verify_chat_integrity(players, tag: str):
    """全部客户端聊天日志：id 全局唯一且严格递增（无重复/乱序/丢失）。"""
    for c in players:
        ids = [x[0] for x in getattr(c, "chat_log", [])]
        if len(ids) != len(set(ids)):
            check(f"[{tag}] {c.name} 聊天重复", False, f"{len(ids)} 条 {len(set(ids))} 唯一")
            return
        if ids != sorted(ids):
            check(f"[{tag}] {c.name} 聊天乱序", False, str(ids))
            return
    seqs = [[x[0] for x in getattr(c, "chat_log", [])] for c in players]
    if len(seqs[0]) > 0 and any(s != seqs[0] for s in seqs[1:]):
        # 调试：输出各端首个分歧点与缺失/多余的消息详情
        for i, s in enumerate(seqs):
            base = set(seqs[0])
            miss = [x for x in s if x not in base]
            extra = [x for x in seqs[0] if x not in set(s)]
            logs = {x[0]: x for x in getattr(players[i], "chat_log", [])}
            detail = ""
            if miss:
                detail += f"独有:{[(m, logs[m][2][:20]) for m in miss[:5]]} "
            if extra:
                detail += f"缺失:{extra[:5]}"
            print(f"    [debug] {players[i].name}: n={len(s)} 首尾=({s[:3]}...{s[-3:]}) {detail}")
        check(f"[{tag}] 各客户端消息序列不一致", False, "")
        return
    check(f"[{tag}] 聊天完整性（{len(seqs[0])} 条，4 端一致）", True)


# ---------------- 对局驱动 ----------------

async def speak_turn(players, alive: list, speaker_idx: int, tag: str):
    """一轮发言：抢话拒绝 → 提交 → 全员聊天同步 → 确认 → 轮到下一位。"""
    speaker = alive[speaker_idx]
    others = [p for p in players if p is not speaker]
    text = f"[{tag}]{speaker.name}第{speaker_idx}轮发言"

    # 非当前发言者提交应被服务器忽略（无快照变化）
    await others[0].game_action({"type": "submit_speech", "text": "抢话测试"})
    snap = await wait_new_snapshot(
        others[0], lambda s: s.get("speeches", {}).get(str(speaker.uid)) == "抢话测试",
        timeout=1.2)
    check(f"[{tag}] 抢话被拒绝（{speaker.name} 的回合）", snap is None)

    # 当前发言者提交 → 全员收到聊天广播
    t0 = time.perf_counter()
    await speaker.game_action({"type": "submit_speech", "text": text})
    for c in players:
        rec = await wait_chat(c, lambda r: r[2] == text and r[3] == "speech", timeout=5)
        check(f"[{tag}] 发言进入聊天（{c.name}）", rec is not None)
    LAT["snapshot"].append((time.perf_counter() - t0) * 1000)

    # 确认 → 下一位（或进入投票）
    await speaker.game_action({"type": "confirm_speech"})
    if speaker_idx + 1 < len(alive):
        nxt = alive[speaker_idx + 1]
        snap = await wait_new_snapshot(
            nxt, lambda s: s.get("currentPlayerId") == str(nxt.uid)
            and s.get("screen") == "play", timeout=5)
        check(f"[{tag}] 轮到 {nxt.name} 发言", snap is not None)
    else:
        snap = await wait_new_snapshot(speaker, lambda s: s.get("screen") == "vote", timeout=8)
        check(f"[{tag}] 全员确认后进入投票", snap is not None)


async def cast_votes(players, voters: list, target, second, tag: str):
    """voters 全体投票（被投者本人改投 second 防自票被忽略），返回预期票型。"""
    expected = {}
    for v in voters:
        t = second if v is target else target
        expected[str(v.uid)] = str(t.uid)
        await v.game_action({"type": "cast_vote", "targetId": t.uid})
    return expected


async def play_game(players, *, tie_round1: bool, tag: str):
    """驱动一整局。tie_round1=True 时第一轮投平票（测平票分支 + 保证进第二轮）。"""
    alive = list(players)
    round_no = 1
    while True:
        if round_no == 1:
            # ---- 身份阶段（仅第一轮） ----
            for c in players:
                await wait_screen_new(c, "identity")
            reveal_t0 = time.perf_counter()
            for c in players:
                await c.game_action({"type": "reveal_identity"})
            for c in players:
                snap = await wait_new_snapshot(
                    c, lambda s: s.get("revealedIdentity") is not None, timeout=5)
                check(f"[{tag}] {c.name} 亮牌后可见本人身份", snap is not None)
            audit_snapshots(players[1], f"{tag}-identity")

            # 严格 10s 守卫：1s 时提前确认必须被拒绝
            await asyncio.sleep(1.0)
            await players[0].game_action({"type": "identity_done"})
            snap = await wait_new_snapshot(
                players[0], lambda s: any(p.get("hasSeenIdentity") for p in s["players"]
                                          if p["id"] == str(players[0].uid)), timeout=1.2)
            check(f"[{tag}] 1s 提前完成身份查看被拒绝", snap is None)

            # 9.95s 发 identity_done（容差内合法，先于 10s 兜底）
            await asyncio.sleep(9.95 - (time.perf_counter() - reveal_t0))
            for c in players:
                await c.game_action({"type": "identity_done"})
            for c in players:
                snap = await wait_new_snapshot(
                    c, lambda s: s.get("screen") == "play", timeout=5)
                check(f"[{tag}] {c.name} 进入发言阶段", snap is not None)
            dur = time.perf_counter() - reveal_t0
            check(f"[{tag}] 身份阶段 ≥ 10s（实测 {dur:.1f}s）", dur >= 9.8)
        else:
            # 后续轮次：直接等新一轮发言快照（round 递增防历史污染）
            snap = await wait_new_snapshot(
                players[0], lambda s: s.get("screen") == "play"
                and s.get("round") == round_no, timeout=8)
            check(f"[{tag}] 第 {round_no} 轮发言开始", snap is not None)

        # ---- 发言阶段（按座位顺序） ----
        for i in range(len(alive)):
            await speak_turn(players, alive, i, tag)

        # ---- 投票阶段 ----
        # 注：最后一位发言者的「进入投票」检查可能已消费本客户端的 vote 快照，
        # 故此处扫描全历史 + round 谓词防轮次污染（start_game 时已清空跨局历史）
        for c in players:
            snap = await c.wait_snapshot(
                lambda s: s.get("screen") == "vote"
                and s.get("round") == round_no
                and s.get("phaseDeadline") is not None, timeout=8)
            check(f"[{tag}] {c.name} 进入投票（含 60s deadline）", snap is not None)

        if round_no == 1 and tie_round1:
            # 平票：两两互投（4 票各 1）→ 无人淘汰 → 直接下一轮
            pairs = [(alive[0], alive[1]), (alive[2], alive[3])]
            for a, b in pairs:
                await a.game_action({"type": "cast_vote", "targetId": b.uid})
                await b.game_action({"type": "cast_vote", "targetId": a.uid})
            tally = await wait_new_snapshot(
                players[0], lambda s: s.get("screen") == "tally", timeout=8)
            check(f"[{tag}] 平票出 tally", tally is not None)
            check(f"[{tag}] 平票无人淘汰",
                  tally is not None and tally["eliminatedId"] is None)
            await players[1].game_action({"type": "continue"})
            round_no += 1
            continue  # 直接进入下一轮发言

        if round_no == 1 or not tie_round1:
            # 正常投票：集中投给 alive[0]
            target, second = alive[0], alive[1]
            expected = await cast_votes(players, alive, target, second, tag)
            tally = await wait_new_snapshot(
                players[0], lambda s: s.get("screen") == "tally", timeout=8)
            check(f"[{tag}] 全员投票后出 tally", tally is not None)
            check(f"[{tag}] votes 视图与预期一致",
                  tally is not None and tally["votes"] == expected,
                  f"{tally['votes'] if tally else None} vs {expected}")
            check(f"[{tag}] 淘汰者为得票最多的 {target.name}",
                  tally is not None and tally["eliminatedId"] == str(target.uid))
            if tag == "G2" and round_no == 2:
                return  # G2 第二轮由断线+弃权分支接管（外部调用）
        else:
            # tie_round1 的第二轮：断线 + 自动弃权分支
            return await vote_with_disconnect(players, alive, tag)

        # ---- tally → eliminate → 下一轮或 gameover ----
        if not tally:
            check(f"[{tag}] tally 缺失，中止对局", False)
            return None
        elim_id = tally["eliminatedId"]
        eliminated = next(p for p in players if str(p.uid) == elim_id)
        await players[1].game_action({"type": "continue"})
        snap = await wait_screen_new(players[1], "eliminate", timeout=5)
        check(f"[{tag}] tally → eliminate", snap is not None)
        await players[1].game_action({"type": "continue"})

        over = await wait_new_snapshot(
            players[1], lambda s: s.get("screen") in ("gameover", "play"), timeout=5)
        if over and over["screen"] == "gameover":
            return finish_gameover_check(players, over, tag)
        alive = [p for p in alive if p is not eliminated]
        round_no += 1
        if round_no > 4:
            check(f"[{tag}] 对局未在 4 轮内结束", False)
            return None


async def vote_with_disconnect(players, alive, tag):
    """投票阶段断线一名玩家 + 其他人不投票 → 60s 超时自动弃权 → tally。"""
    victim = alive[-1]   # 断线的玩家
    voter = alive[0]     # 唯一投票者
    target = alive[1]    # 被投的人

    # victim 关闭 WS（模拟暂时断网/退出 App）
    await victim.ws.close()
    await asyncio.sleep(2.0)

    # 其他人应看到 victim offline
    m = await players[0].wait_for(
        "room:state", lambda m: any(p.get("online") is False and p["id"] == str(victim.uid)
                                    for p in m["room"]["players"]), timeout=5)
    check(f"[{tag}] 断线后其他人看到 offline", m is not None)

    # 只有 voter 投票；target 与 victim 均不投（victim 已断线）
    await voter.game_action({"type": "cast_vote", "targetId": target.uid})

    # 60s + 400ms 宽限后超时结算（未投票 = 弃权）
    # 注意：等待期间全员持续消费，避免协议层队列积压触发流控 → PONG 断连
    t0 = time.perf_counter()
    tally = None
    deadline = time.perf_counter() + 70
    while time.perf_counter() < deadline:
        for c in players:
            if c is not victim:
                await c.drain(0.3)
        pull_chat(players[0])
        tally = await wait_new_snapshot(
            players[0], lambda s: s.get("screen") == "tally", timeout=0.5)
        if tally is not None:
            break
    took = time.perf_counter() - t0
    check(f"[{tag}] 60s 超时自动弃权出 tally（等待 {took:.1f}s）", tally is not None)
    check(f"[{tag}] 弃权后单票淘汰 {target.name}",
          tally is not None and tally["eliminatedId"] == str(target.uid))
    check(f"[{tag}] 弃权者不计票",
          tally is not None and set(tally["votes"].keys()) == {str(voter.uid)})

    # victim 重连：connected + room:state（恢复房间视图）
    pull_chat(victim)  # 先把未入账的聊天记下，再清收件箱
    victim.inbox = []
    await victim.connect()
    m = await victim.wait_for("connected", timeout=5)
    check(f"[{tag}] 断线玩家重连成功", m is not None)
    m = await victim.wait_for("room:state", timeout=5)
    check(f"[{tag}] 重连后恢复房间状态", m is not None
          and any(p["id"] == str(victim.uid) and p.get("online") for p in m["room"]["players"]))
    # chat:history 补发断线期间的聊天（按 id 合并去重）
    m = await victim.wait_for("chat:history", timeout=5)
    check(f"[{tag}] 重连后补发聊天历史", m is not None)
    if m:
        merge_history(victim, m["messages"])
    # game:sync 恢复对局快照
    await victim.send({"type": "game:sync"})
    snap = await wait_new_snapshot(victim, lambda s: s.get("screen") == "tally", timeout=5)
    check(f"[{tag}] 重连后 game:sync 恢复对局视图", snap is not None)

    # 继续 → eliminate → gameover 或下一轮
    await players[0].game_action({"type": "continue"})
    await wait_screen_new(players[0], "eliminate", timeout=5)
    await players[0].game_action({"type": "continue"})
    over = await wait_new_snapshot(
        players[0], lambda s: s.get("screen") in ("gameover", "play"), timeout=5)
    if over and over["screen"] == "gameover":
        return finish_gameover_check(players, over, tag)
    if over is None:
        check(f"[{tag}] eliminate 后未收到 gameover/play 快照", False)
        return None
    # 兜底：再走一轮（必出 gameover）——over 即新一轮 play 快照
    snap = over
    alive_ids = [p["id"] for p in snap["players"] if p["isAlive"]]
    alive2 = [p for p in players if str(p.uid) in alive_ids]
    for i in range(len(alive2)):
        await speak_turn(players, alive2, i, tag)
    target = alive2[0]
    await cast_votes(players, alive2, target, alive2[1], tag)
    await wait_new_snapshot(players[0], lambda s: s.get("screen") == "tally", timeout=8)
    await players[0].game_action({"type": "continue"})
    await wait_screen_new(players[0], "eliminate", timeout=5)
    await players[0].game_action({"type": "continue"})
    over = await wait_screen_new(players[0], "gameover", timeout=5)
    check(f"[{tag}] 最终 gameover", over is not None)
    return finish_gameover_check(players, over, tag) if over else None


def finish_gameover_check(players, over: dict, tag: str):
    """gameover 快照校验：全员身份/双词/胜负一致性。"""
    idents = over.get("identities") or {}
    check(f"[{tag}] gameover 下发全员身份", len(idents) == 4)
    roles = [v["role"] for v in idents.values()]
    check(f"[{tag}] 恰好 1 卧底 3 平民", roles.count("undercover") == 1)
    for pid, ident in idents.items():
        expect = over["civilianWord"] if ident["role"] == "civilian" else over["undercoverWord"]
        check(f"[{tag}] {pid} 的词与角色一致", ident["word"] == expect)
    alive_map = {p["id"]: p["isAlive"] for p in over["players"]}
    uc_alive = any(ident["role"] == "undercover" and alive_map.get(pid)
                   for pid, ident in idents.items())
    if over["winner"] == "undercover":
        check(f"[{tag}] 卧底胜利判定（卧底存活）", uc_alive)
    else:
        check(f"[{tag}] 平民胜利判定（卧底已出局）", not uc_alive)
    return over


async def start_game(players):
    """全员准备 + 房主开局。"""
    for c in players:
        c.snapshots = []  # 新一局：清空快照历史，防跨局/跨轮污染
        await c.send({"type": "room:ready", "ready": True})
    await players[0].wait_for("room:state", lambda m: all(
        p["isReady"] for p in m["room"]["players"]), timeout=5)
    await players[0].send({"type": "room:start"})
    for c in players:
        m = await c.wait_for("room:state", lambda m: m["room"]["status"] == "playing", timeout=5)
        check(f"{c.name} 收到开局（status=playing）", m is not None)


async def main() -> int:
    t_start = time.perf_counter()
    res = ResSampler()
    try:
        import psutil
        for p in psutil.process_iter(["pid", "cmdline", "name"]):
            cl = " ".join(p.info["cmdline"] or [])
            if ("run.py" in cl or "uvicorn" in cl) and "python" in (p.info["name"] or "").lower():
                res.start(p.info["pid"])
                break
    except Exception:
        pass

    # ============ A. 账号 / 好友 ============
    print("== A. 注册 4 名玩家 + 登录 + uid6 ==")
    players: list[Client] = []
    for i in range(4):
        name = f"ff_p{i}_{int(time.time() * 1000) & 0xffffff:x}"
        st, resp = timed_http("POST", "/api/auth/register", {
            "username": name, "nickname": f"测试{i}", "password": "test123"})
        check(f"注册 p{i}", st == 200, str(resp))
        c = Client(name)
        c.token = resp["access_token"]
        c.refresh = resp["refresh_token"]
        c.user = resp["user"]
        c.uid = int(resp["user"]["id"])
        players.append(c)

    for i, c in enumerate(players):
        st, resp = timed_http("POST", "/api/auth/login",
                              {"username": c.name, "password": "test123"})
        check(f"p{i} 重新登录", st == 200 and "access_token" in resp)

    uid6s = [c.user.get("uid6", "") for c in players]
    check("uid6 均为 6 位数字", all(u.isdigit() and len(u) == 6 for u in uid6s), str(uid6s))
    check("uid6 全局唯一", len(set(uid6s)) == 4)

    print("== A2. 好友关系（uid6 精确搜索 + 申请 + 接受） ==")
    for i in (1, 2, 3):
        st, resp = timed_http("GET", f"/api/users/search?q={uid6s[i]}", token=players[0].token)
        ok = st == 200 and len(resp.get("users", [])) == 1 \
            and resp["users"][0]["id"] == str(players[i].uid)
        check(f"uid6 搜索 p{i}", ok, str(resp))
        st, resp = timed_http("POST", "/api/friends/requests",
                              {"userId": players[i].uid}, token=players[0].token)
        check(f"p0 → p{i} 好友申请", st == 200, str(resp))
    for i in (1, 2, 3):
        st, resp = timed_http("GET", "/api/friends/requests", token=players[i].token)
        reqs = resp.get("requests", [])
        check(f"p{i} 收到申请", st == 200 and len(reqs) == 1)
        st, resp = timed_http("POST", f"/api/friends/requests/{reqs[0]['id']}/respond",
                              {"accept": True}, token=players[i].token)
        check(f"p{i} 接受好友", st == 200)
    st, resp = timed_http("GET", "/api/friends", token=players[0].token)
    check("p0 好友列表 3 人", st == 200 and len(resp.get("friends", [])) == 3)

    # ============ B. 房间 + 准备压力 ============
    print("== B. 建房 / WS / 邀请 / 加入 ==")
    st, resp = timed_http("POST", "/api/rooms", token=players[0].token)
    check("房主建房", st == 200 and resp["room"]["isHost"])
    code = resp["room"]["code"]
    for c in players:
        await c.connect()
    for c in players:
        m = await c.wait_for("connected", timeout=5)
        check(f"{c.name} WS connected", m is not None)

    for i in (1, 2, 3):
        await players[0].send({"type": "room:invite", "userId": players[i].uid})
        m = await players[i].wait_for("room:invite", timeout=5)
        check(f"p{i} 收到邀请", m is not None and m["invite"]["roomCode"] == code)
        await players[i].send({"type": "room:invite_respond",
                               "inviteId": m["invite"]["id"], "accept": True})
    for c in players:
        m = await c.wait_for("room:state",
                             lambda m: len(m["room"]["players"]) == 4, timeout=5)
        check(f"{c.name} 看到 4 人房间", m is not None)

    # 统一合并加入时的 chat:history（与真实客户端一致：历史+实时按 id 合并去重）
    for c in players:
        m = await c.wait_for("chat:history", timeout=5)
        check(f"{c.name} 收到加入时聊天历史", m is not None)
        if m:
            merge_history(c, m["messages"])

    print("== B2. 准备状态并发压力（4 人 × 8 次快速切换） ==")
    async def toggle(c: Client, n: int):
        for i in range(n):
            await c.send({"type": "room:ready", "ready": i % 2 == 0})
            await asyncio.sleep(0.05)
    await asyncio.gather(*(toggle(c, 8) for c in players))
    # 排空风暴积压（128 条广播），确保读到最终收敛状态
    await asyncio.sleep(1.0)
    await drain_all(players, 1.0)
    await drain_all(players, 0.5)
    finals = []
    for c in players:
        states = c.take("room:state")
        final = states[-1] if states else None
        readys = {p["id"]: p["isReady"] for p in final["room"]["players"]} if final else None
        check(f"{c.name} 状态收敛为全员未准备",
              readys is not None and all(not v for v in readys.values()), str(readys))
        if readys is not None:
            finals.append(readys)
    check("[toggle-stress] 各端房间状态一致",
          len(finals) == 4 and all(f == finals[0] for f in finals[1:]))

    # 准备广播延迟（单次）
    t0 = time.perf_counter()
    await players[3].send({"type": "room:ready", "ready": True})
    m = await players[0].wait_for(
        "room:state", lambda m: any(p["id"] == str(players[3].uid) and p["isReady"]
                                    for p in m["room"]["players"]), timeout=5)
    LAT["ready"].append((time.perf_counter() - t0) * 1000)
    check("p4 准备状态广播", m is not None)
    await drain_all(players, 0.3)
    for c in players:
        c.take("room:state")

    # ============ C. 对局 1（正常投票路线） ============
    print("== C. 对局 1：全流程（身份安全 / 10s / 发言 / 投票 / 结算） ==")
    await start_game(players)
    await play_game(players, tie_round1=False, tag="G1")

    rec = await wait_chat(players[0], lambda r: r[3] == "system" and "游戏结束" in r[2])
    check("游戏结束系统消息", rec is not None)
    gameover1_id = rec[0] if rec else 0
    for c in players:
        pull_chat(c)

    print("== C2. 再来一局 → 房间回 waiting ==")
    await players[0].game_action({"type": "play_again"})
    m = await players[0].wait_for("room:state",
                                  lambda m: m["room"]["status"] == "waiting"
                                  and not any(p["isReady"] for p in m["room"]["players"]),
                                  timeout=5)
    check("play_again 回 waiting 全员取消准备", m is not None)
    await drain_all(players, 1.0)
    for c in players:
        c.take("room:state")
        pull_chat(c)

    # ============ D. 对局 2：平票 + 断线 + 自动弃权 + 重连 ============
    print("== D. 对局 2：平票 / 断线 / 60s 自动弃权 / 重连恢复 ==")
    await start_game(players)
    await play_game(players, tie_round1=True, tag="G2")
    for c in players:
        pull_chat(c)
    rec = await wait_chat(players[0], lambda r: r[3] == "system" and "游戏结束" in r[2]
                          and r[0] > gameover1_id)
    check("对局 2 游戏结束系统消息", rec is not None)
    await players[0].game_action({"type": "play_again"})
    await players[0].wait_for("room:state", lambda m: m["room"]["status"] == "waiting", timeout=5)
    await drain_all(players, 1.0)
    for c in players:
        c.take("room:state")
        pull_chat(c)

    # ============ F. 聊天压力：50 条并发 ============
    print("== F. 聊天压力（4 端共 50 条快速发送） ==")
    stress_texts = [f"stress-{i:02d}" for i in range(50)]
    t0 = time.perf_counter()
    for i, text in enumerate(stress_texts):
        await players[i % 4].send({"type": "chat:send", "text": text})
    send_all_t = time.perf_counter() - t0

    got = {c.name: [] for c in players}
    deadline = time.perf_counter() + 15
    while time.perf_counter() < deadline:
        await drain_all(players, 0.3)
        for c in players:
            pull_chat(c)
            got[c.name] = [x for x in getattr(c, "chat_log", [])
                           if x[2].startswith("stress-")]
        if all(len(v) >= 50 for v in got.values()):
            break
    total_t = time.perf_counter() - t0
    for c in players:
        check(f"{c.name} 收到全部 50 条", len(got[c.name]) == 50,
              f"{len(got[c.name])}/50")
    base = [x[2] for x in got[players[0].name]]
    # 4 条独立 WS 连接的跨连接到达顺序无全局保证；
    # 同一发送者（同连接）的消息顺序必须严格保持
    order_ok = True
    for s in range(4):
        expect = [t for t in stress_texts if int(t.split("-")[1]) % 4 == s]
        recv_seq = [x[2] for x in got[players[0].name] if x[1] == str(players[s].uid)]
        if recv_seq != expect:
            order_ok = False
    check("逐发送者消息顺序正确", order_ok)
    for c in players[1:]:
        check(f"{c.name} 消息序列一致", [x[2] for x in got[c.name]] == base)
    LAT["chat"].append(total_t * 1000 / 50)
    print(f"  （50 条发送耗时 {send_all_t:.2f}s，全部到达耗时 {total_t:.2f}s）")

    # ============ G. 语音信令压力 ============
    print("== G. 语音信令压力（state ×10 / signal ×40） ==")
    t0 = time.perf_counter()
    for i in range(10):
        await players[0].send({"type": "voice:state", "mic": i % 2 == 0})
        await asyncio.sleep(0.03)
    states = []
    deadline = time.perf_counter() + 5
    while time.perf_counter() < deadline and len(states) < 10:
        m = await players[1].wait_for("voice:state", timeout=0.5)
        if m:
            states.append(m["mic"])
    LAT["snapshot"].append((time.perf_counter() - t0) * 1000)
    check("voice:state 10 次全部到达", len(states) == 10, str(len(states)))
    check("voice:state 交替且有序", all(states[i] != states[i + 1] for i in range(len(states) - 1)))

    t0 = time.perf_counter()
    for i in range(40):
        await players[0].send({"type": "voice:signal", "to": players[1].uid,
                               "data": {"kind": "candidate", "candidate": {"candidate": f"cand-{i}"}}})
    sigs = []
    deadline = time.perf_counter() + 5
    while time.perf_counter() < deadline and len(sigs) < 40:
        m = await players[1].wait_for(
            "voice:signal", lambda m: m.get("data", {}).get("candidate", {})
            .get("candidate", "").startswith("cand-"), timeout=0.5)
        if m:
            sigs.append(m["data"]["candidate"]["candidate"])
    LAT["chat"].append((time.perf_counter() - t0) * 1000 / 40)
    check("voice:signal 40 条全部中继", len(sigs) == 40, str(len(sigs)))
    check("voice:signal 顺序保持", sigs == [f"cand-{i}" for i in range(40)])
    await drain_all(players, 0.5)
    stray = players[2].take("voice:signal") + players[3].take("voice:signal")
    check("无关玩家不收信令", len(stray) == 0)

    # ============ H. WS 稳定性 ============
    print("== H. WS 稳定性（全程单连接 + ping/pong） ==")
    await drain_all(players, 0.5)
    for c in players:
        pull_chat(c)
    for c in players:
        c.inbox = []  # 清掉历史 pong 再测
        await c.send({"type": "ping"})
        m = await c.wait_for("pong", timeout=5)
        check(f"{c.name} 连接存活（ping/pong）", m is not None)
    errs = []
    for c in players:
        errs += [(c.name, e.get("detail")) for e in c.take("error")]
    check("无服务器错误", len(errs) == 0, str(errs))

    verify_chat_integrity(players, "全局")

    # ============ 收尾 ============
    print("== I. 离开房间 / 清理 ==")
    for c in players:
        await c.send({"type": "room:leave"})
        try:
            await c.ws.close()
        except Exception:
            pass

    for c in players:
        audit_snapshots(c, f"final-{c.name}")
    lat_report()
    print("\n---------- 服务器资源 ----------")
    res.report()
    total = time.perf_counter() - t_start
    print(f"\n========== 总耗时 {total:.1f}s | RESULT: {len(PASS)} passed, {len(FAIL)} failed ==========")
    if FAIL:
        print("失败项：")
        for f in FAIL:
            print(f"  ✗ {f}")
    return 1 if FAIL else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
