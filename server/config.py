"""
谁是卧底联机服务器 — 配置
开发电脑即本地服务器：SQLite + 内存房间/对局状态。
参考 Vocabulary-APP 的配置组织方式（路径集中、密钥自动生成、环境变量可覆盖）。
"""
import os
import pathlib
import secrets

BASE_DIR = pathlib.Path(__file__).resolve().parent          # server/
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "undercover.db"
SECRET_KEY_FILE = BASE_DIR / ".secret_key"

DATA_DIR.mkdir(parents=True, exist_ok=True)


def _load_secret_key() -> str:
    """首次启动生成随机密钥并持久化；生产环境可用环境变量覆盖。"""
    if SECRET_KEY_FILE.exists():
        key = SECRET_KEY_FILE.read_text(encoding="utf-8").strip()
        if key:
            return key
    key = secrets.token_urlsafe(48)
    SECRET_KEY_FILE.write_text(key, encoding="utf-8")
    return key


# ---------- JWT ----------
SECRET_KEY = os.environ.get("UC_SECRET_KEY") or _load_secret_key()
ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = int(os.environ.get("UC_ACCESS_MINUTES", "120"))   # Access 2h（个人项目放宽）
REFRESH_TOKEN_DAYS = int(os.environ.get("UC_REFRESH_DAYS", "30"))        # Refresh 30d

# ---------- 房间 ----------
ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
ROOM_CODE_LEN = 4
ROOM_MAX_PLAYERS = 4
# 房间空闲（无人在线）多久后自动解散（秒）
ROOM_IDLE_TTL_SECONDS = 30 * 60
# 房主下线后宽限期（秒）：宽限期内重连不移交房主
HOST_GRACE_SECONDS = 60

# ---------- 游戏节奏（毫秒）— 与客户端 mock-session 语义一致 ----------
IDENTITY_REVEAL_MS = 10_000      # 身份牌强制展示：不满 10s 一律不允许流转
IDENTITY_REVEAL_TOLERANCE_MS = 150  # 网络抖动容差（与客户端 mock 相同）
SPEAK_LIMIT_MS = 60_000          # 每位玩家发言限时
VOTE_LIMIT_MS = 60_000           # 全员投票限时（超时未投 = 弃权）
PHASE_GRACE_MS = 400             # 服务器超时兜底定时器的额外宽限

# 邀请有效期（秒）：过期未响应视为自动拒绝
INVITE_TTL_SECONDS = 60

# ---------- WebSocket ----------
# 心跳：客户端 ping 间隔 25s；服务端 70s 无任何消息即断开
HEARTBEAT_TIMEOUT = 70
CLOSE_UNAUTHORIZED = 4401        # 客户端收到后走 Refresh Token 重连

# ---------- 服务器 ----------
HOST = os.environ.get("UC_HOST", "0.0.0.0")   # 0.0.0.0：局域网手机直连 + Tunnel 映射
PORT = int(os.environ.get("UC_PORT", "8000"))

DEBUG = os.environ.get("UC_DEBUG", "1") == "1"
