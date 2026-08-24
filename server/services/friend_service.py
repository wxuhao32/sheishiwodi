"""
谁是卧底联机服务器 — 好友服务
好友列表（含在线状态）/ 搜索用户 / 申请 / 接受 / 拒绝。
在线状态由 ws_hub + room_manager 提供（本模块只读）。
"""
import db


def _friend_status(uid: int, online_set, room_manager) -> str:
    if uid not in online_set:
        return "offline"
    room = room_manager.room_of(uid)
    if room is not None and room.status == "playing":
        return "in-game"
    return "online"


def list_friends(uid: int, online_set, room_manager) -> list[dict]:
    rows = db.query_all(
        "SELECT u.id, u.uid6, u.username, u.nickname, u.avatar FROM friendships f "
        "JOIN users u ON u.id = f.friend_id WHERE f.user_id=? ORDER BY u.nickname",
        (uid,),
    )
    return [
        {
            "id": str(r["id"]),
            "uid6": r["uid6"],
            "username": r["username"],
            "name": r["nickname"],
            "avatar": r["avatar"],
            "status": _friend_status(r["id"], online_set, room_manager),
        }
        for r in rows
    ]


def search_users(uid: int, q: str, limit: int = 20) -> list[dict]:
    q = (q or "").strip()
    if not q:
        return []
    if q.isdigit() and len(q) == 6:
        # 6 位纯数字：按唯一 ID 精确匹配（核心身份识别方式）
        rows = db.query_all(
            "SELECT id, uid6, username, nickname, avatar FROM users "
            "WHERE uid6=? LIMIT ?",
            (q, limit),
        )
    else:
        rows = db.query_all(
            "SELECT id, uid6, username, nickname, avatar FROM users "
            "WHERE username LIKE ? OR nickname LIKE ? "
            "ORDER BY (username = ?) DESC, id LIMIT ?",
            (f"%{q}%", f"%{q}%", q, limit),
        )
    out = []
    for r in rows:
        if r["id"] == uid:
            continue
        rel = relationship(uid, r["id"])
        out.append(
            {
                "id": str(r["id"]),
                "uid6": r["uid6"],
                "username": r["username"],
                "name": r["nickname"],
                "avatar": r["avatar"],
                "relation": rel,  # none / pending_out / pending_in / friend
            }
        )
    return out


def relationship(uid: int, other: int) -> str:
    if db.query_one(
        "SELECT 1 AS ok FROM friendships WHERE user_id=? AND friend_id=?",
        (uid, other),
    ):
        return "friend"
    if db.query_one(
        "SELECT 1 AS ok FROM friend_requests WHERE from_user=? AND to_user=? AND status='pending'",
        (uid, other),
    ):
        return "pending_out"
    if db.query_one(
        "SELECT 1 AS ok FROM friend_requests WHERE from_user=? AND to_user=? AND status='pending'",
        (other, uid),
    ):
        return "pending_in"
    return "none"


def list_requests(uid: int) -> list[dict]:
    rows = db.query_all(
        "SELECT r.id, r.from_user, u.uid6, u.username, u.nickname, u.avatar, r.created_at "
        "FROM friend_requests r JOIN users u ON u.id = r.from_user "
        "WHERE r.to_user=? AND r.status='pending' ORDER BY r.id DESC",
        (uid,),
    )
    return [
        {
            "id": r["id"],
            "from": {
                "id": str(r["from_user"]),
                "uid6": r["uid6"],
                "username": r["username"],
                "name": r["nickname"],
                "avatar": r["avatar"],
            },
            "createdAt": r["created_at"],
        }
        for r in rows
    ]


def create_request(uid: int, to_uid: int) -> None:
    if uid == to_uid:
        raise ValueError("不能添加自己为好友")
    if db.query_one("SELECT 1 AS ok FROM users WHERE id=?", (to_uid,)) is None:
        raise ValueError("用户不存在")
    rel = relationship(uid, to_uid)
    if rel == "friend":
        raise ValueError("已经是好友")
    if rel == "pending_out":
        raise ValueError("已发送过申请，等待对方处理")
    if rel == "pending_in":
        # 对方也向我发过申请 → 直接成为好友
        _accept_row(uid, to_uid)
        return
    db.execute(
        "INSERT INTO friend_requests (from_user, to_user) VALUES (?,?)",
        (uid, to_uid),
    )


def respond_request(uid: int, request_id: int, accept: bool) -> None:
    row = db.query_one(
        "SELECT * FROM friend_requests WHERE id=? AND to_user=? AND status='pending'",
        (request_id, uid),
    )
    if row is None:
        raise ValueError("申请不存在或已处理")
    status = "accepted" if accept else "rejected"
    db.execute(
        "UPDATE friend_requests SET status=?, responded_at=datetime('now','localtime') WHERE id=?",
        (status, request_id),
    )
    if accept:
        _accept_row(uid, row["from_user"])


def _accept_row(uid: int, other: int) -> None:
    """双向写 friendships；顺手把双方之间旧的 pending 申请清掉。"""
    db.execute(
        "INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?,?)",
        (uid, other),
    )
    db.execute(
        "INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?,?)",
        (other, uid),
    )
    db.execute(
        "UPDATE friend_requests SET status='accepted', responded_at=datetime('now','localtime') "
        "WHERE (from_user=? AND to_user=?) OR (from_user=? AND to_user=?)",
        (uid, other, other, uid),
    )


def friend_ids(uid: int) -> list[int]:
    return [
        r["friend_id"]
        for r in db.query_all(
            "SELECT friend_id FROM friendships WHERE user_id=?", (uid,)
        )
    ]
