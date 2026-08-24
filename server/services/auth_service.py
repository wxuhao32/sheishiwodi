"""
谁是卧底联机服务器 — 账号服务
注册 / 登录 / Refresh 旋转 / 登出 / 当前用户。
密码 Argon2id；Refresh Token 哈希落库可撤销。
"""
import sqlite3

import config
import db
import security

AVATARS = ("ning", "lin", "man", "bei")


def public_user(row) -> dict:
    return {
        "id": str(row["id"]),   # 统一字符串：与 friends/rooms 接口一致（客户端按 string 校验凭证）
        "uid6": row["uid6"],
        "username": row["username"],
        "name": row["nickname"],
        "avatar": row["avatar"],
    }


def get_user(user_id: int) -> dict | None:
    row = db.query_one("SELECT * FROM users WHERE id=?", (user_id,))
    return dict(row) if row else None


def register(username: str, nickname: str, password: str) -> tuple[dict, dict]:
    """返回 (user_public, tokens)。异常由路由层转 HTTP 状态。"""
    username = (username or "").strip()
    nickname = (nickname or "").strip()
    if not username or len(username) < 2:
        raise ValueError("用户名至少 2 个字符")
    if len(username) > 16:
        raise ValueError("用户名过长")
    if nickname and len(nickname) > 12:
        raise ValueError("昵称过长（≤12 字）")
    err = security.validate_password_strength(password)
    if err:
        raise ValueError(err)
    # 头像按注册顺序轮换分配；6 位数字 ID 由服务器生成（全局唯一、永久绑定）
    count_row = db.query_one("SELECT COUNT(*) AS c FROM users")
    avatar = AVATARS[(count_row["c"] if count_row else 0) % len(AVATARS)]
    try:
        uid = db.execute(
            "INSERT INTO users (uid6, username, nickname, password_hash, avatar) VALUES (?,?,?,?,?)",
            (db.gen_uid6(), username, nickname or username, security.hash_password(password), avatar),
        )
    except sqlite3.IntegrityError:
        raise ValueError("用户名已被注册")
    row = db.query_one("SELECT * FROM users WHERE id=?", (uid,))
    return public_user(row), issue_tokens(uid)


def login(username: str, password: str) -> tuple[dict, dict]:
    row = db.query_one("SELECT * FROM users WHERE username=?", ((username or "").strip(),))
    if row is None or not security.verify_password(row["password_hash"], password or ""):
        raise ValueError("用户名或密码错误")
    return public_user(row), issue_tokens(row["id"])


def issue_tokens(user_id: int) -> dict:
    """Access + Refresh（Refresh 哈希落影子表）。"""
    access = security.create_access_token(user_id)
    refresh, _jti, exp_iso = security.create_refresh_token(user_id)
    db.execute(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?,?,?)",
        (user_id, security.sha256_hex(refresh), exp_iso),
    )
    return {"access_token": access, "refresh_token": refresh}


def refresh_tokens(refresh_token: str) -> tuple[dict, dict]:
    """旋转：旧 Refresh 作废，签发新对。"""
    payload = security.decode_token(refresh_token, expected_type="refresh")
    uid = int(payload["sub"])
    token_hash = security.sha256_hex(refresh_token)
    row = db.query_one(
        "SELECT * FROM refresh_tokens WHERE token_hash=? AND revoked=0", (token_hash,)
    )
    if row is None:
        raise ValueError("登录已失效，请重新登录")
    db.execute("UPDATE refresh_tokens SET revoked=1 WHERE id=?", (row["id"],))
    user = get_user(uid)
    if user is None:
        raise ValueError("用户不存在")
    return public_user_row(user), issue_tokens(uid)


def public_user_row(user: dict) -> dict:
    return {
        "id": str(user["id"]),  # 统一字符串：与 public_user 一致
        "uid6": user["uid6"],
        "username": user["username"],
        "name": user["nickname"],
        "avatar": user["avatar"],
    }


def logout(refresh_token: str | None) -> None:
    if not refresh_token:
        return
    db.execute(
        "UPDATE refresh_tokens SET revoked=1 WHERE token_hash=?",
        (security.sha256_hex(refresh_token),),
    )


def user_from_access_token(token: str) -> dict | None:
    """WS/REST 共用的 Access Token 解析。"""
    if not token:
        return None
    try:
        payload = security.decode_token(token, expected_type="access")
        return get_user(int(payload["sub"]))
    except Exception:
        return None
