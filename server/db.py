"""
谁是卧底联机服务器 — SQLite 数据层
表：
  users            用户账户（Argon2id 密码哈希）
  refresh_tokens   Refresh Token 影子表（存哈希，支持撤销/旋转）
  friendships      好友关系（双向各一行，查询简单）
  friend_requests  好友申请（pending/accepted/rejected）
  rooms            房间（持久化记录；实时权威状态在内存 room_service）
  room_players     房间成员
  games            对局记录
  game_players     对局成员（身份/词语——仅服务端与复盘可见）
  messages         房间聊天/发言消息（永久保存）
"""
import sqlite3
import threading

import config

_WRITE_LOCK = threading.Lock()

_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    uid6          TEXT    NOT NULL UNIQUE,          -- 全局唯一 6 位数字 ID（注册时分配，永久绑定）
    username      TEXT    NOT NULL UNIQUE,          -- 登录账号（唯一）
    nickname      TEXT    NOT NULL,                 -- 昵称（展示名）
    password_hash TEXT    NOT NULL,                 -- Argon2id
    avatar        TEXT    NOT NULL DEFAULT 'ning',  -- 头像 id：ning/lin/man/bei
    created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT    NOT NULL UNIQUE,             -- sha256(refresh_token)
    expires_at TEXT    NOT NULL,
    revoked    INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS friendships (
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT  NOT NULL DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (user_id, friend_id)
);

CREATE TABLE IF NOT EXISTS friend_requests (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    from_user    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_user      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status       TEXT    NOT NULL DEFAULT 'pending', -- pending/accepted/rejected
    created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    responded_at TEXT,
    UNIQUE (from_user, to_user)
);

CREATE TABLE IF NOT EXISTS rooms (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    code         TEXT    NOT NULL UNIQUE,
    host_user_id INTEGER NOT NULL REFERENCES users(id),
    status       TEXT    NOT NULL DEFAULT 'waiting', -- waiting/playing/closed
    created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    closed_at    TEXT
);

CREATE TABLE IF NOT EXISTS room_players (
    room_id   INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seat      INTEGER NOT NULL,
    ready     INTEGER NOT NULL DEFAULT 0,
    joined_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS games (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id    INTEGER NOT NULL REFERENCES rooms(id),
    status     TEXT    NOT NULL DEFAULT 'playing',  -- playing/finished
    rounds     INTEGER NOT NULL DEFAULT 0,
    winner     TEXT,                                 -- civilian/undercover
    created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    ended_at   TEXT
);

CREATE TABLE IF NOT EXISTS game_players (
    game_id     INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL REFERENCES users(id),
    role        TEXT    NOT NULL,                    -- civilian/undercover
    word        TEXT    NOT NULL,
    eliminated  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (game_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id    INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    game_id    INTEGER,                              -- 关联对局（聊天可为空）
    user_id    INTEGER,                              -- NULL = 系统消息
    kind       TEXT    NOT NULL DEFAULT 'chat',      -- chat/speech/system
    text       TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_room_players_user ON room_players(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_id, id);
CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id);
"""

_conn: sqlite3.Connection | None = None


def get_conn() -> sqlite3.Connection:
    """单连接 + 写锁：SQLite 个人规模足够，避免多连接写冲突。"""
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(
            config.DB_PATH,
            check_same_thread=False,
            timeout=10,
        )
        _conn.row_factory = sqlite3.Row
        _conn.execute("PRAGMA journal_mode=WAL")
        _conn.execute("PRAGMA foreign_keys=ON")
    return _conn


def _gen_uid6_once() -> str:
    """生成一个未占用的 6 位数字 ID（随机 + 查重；失败兜底顺序扫描）。"""
    import random

    for _ in range(500):
        cand = f"{random.randint(100000, 999999)}"
        if not query_one("SELECT 1 AS ok FROM users WHERE uid6=?", (cand,)):
            return cand
    # 随机重试用尽（几乎不可能）：顺序扫描第一个空号
    base = 100000
    while query_one("SELECT 1 AS ok FROM users WHERE uid6=?", (f"{base}",)):
        base += 1
    return f"{base}"


def _migrate_uid6() -> None:
    """老库迁移：users 表缺 uid6 列时补列 + 为存量用户回填唯一 ID。"""
    conn = get_conn()
    cols = [r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()]
    if "uid6" in cols:
        return
    conn.execute("ALTER TABLE users ADD COLUMN uid6 TEXT")
    rows = conn.execute("SELECT id FROM users ORDER BY id").fetchall()
    for r in rows:
        conn.execute("UPDATE users SET uid6=? WHERE id=?", (_gen_uid6_once(), r["id"]))
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_uid6 ON users(uid6)")
    conn.commit()


def init_db() -> None:
    with _WRITE_LOCK:
        get_conn().executescript(_SCHEMA)
        _migrate_uid6()
        get_conn().commit()


def gen_uid6() -> str:
    """公开接口：注册时分配新的 6 位数字 ID。"""
    return _gen_uid6_once()


def query_all(sql: str, params: tuple = ()) -> list[sqlite3.Row]:
    return get_conn().execute(sql, params).fetchall()


def query_one(sql: str, params: tuple = ()) -> sqlite3.Row | None:
    return get_conn().execute(sql, params).fetchone()


def execute(sql: str, params: tuple = ()) -> int:
    """写操作（带锁）；返回 lastrowid。"""
    with _WRITE_LOCK:
        cur = get_conn().execute(sql, params)
        get_conn().commit()
        return cur.lastrowid or 0
