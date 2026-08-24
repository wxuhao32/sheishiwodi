"""
谁是卧底联机服务器 — 安全层
密码：Argon2id（argon2-cffi，OWASP 推荐）
令牌：JWT（PyJWT）— Access Token(2h) + Refresh Token(30d，服务端影子表可撤销/旋转)
"""
import datetime
import hashlib
import uuid

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

import config

_ph = PasswordHasher()


# ---------- 密码 ----------

def hash_password(plain: str) -> str:
    return _ph.hash(plain)


def verify_password(password_hash: str, plain: str) -> bool:
    try:
        _ph.verify(password_hash, plain)
        return True
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def validate_password_strength(pwd: str) -> str | None:
    """密码强度校验（与客户端一致：≥6 位即可，个人项目从简）。"""
    if not pwd or len(pwd) < 6:
        return "密码至少 6 位"
    if len(pwd) > 64:
        return "密码过长"
    return None


# ---------- JWT ----------

def _now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def create_access_token(user_id: int) -> str:
    payload = {
        "sub": str(user_id),
        "type": "access",
        "exp": _now() + datetime.timedelta(minutes=config.ACCESS_TOKEN_MINUTES),
        "iat": _now(),
    }
    return jwt.encode(payload, config.SECRET_KEY, algorithm=config.ALGORITHM)


def create_refresh_token(user_id: int) -> tuple[str, str, str]:
    """返回 (token, jti, expires_at_iso)。token 给客户端，哈希存影子表。"""
    jti = uuid.uuid4().hex
    exp = _now() + datetime.timedelta(days=config.REFRESH_TOKEN_DAYS)
    payload = {"sub": str(user_id), "type": "refresh", "jti": jti, "exp": exp, "iat": _now()}
    token = jwt.encode(payload, config.SECRET_KEY, algorithm=config.ALGORITHM)
    return token, jti, exp.isoformat()


def decode_token(token: str, expected_type: str | None = None) -> dict:
    """解析并校验 JWT；无效/过期抛 jwt.PyJWTError。"""
    payload = jwt.decode(token, config.SECRET_KEY, algorithms=[config.ALGORITHM])
    if expected_type and payload.get("type") != expected_type:
        raise jwt.InvalidTokenError(f"token type mismatch: {payload.get('type')}")
    return payload


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()
