"""公共依赖：Bearer Token 解析。"""
from fastapi import Header, HTTPException

from services import auth_service


def require_user(authorization: str = Header(default="")) -> dict:
    """Authorization: Bearer <access_token> → 用户行；失败抛 401。"""
    token = ""
    if authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    user = auth_service.user_from_access_token(token)
    if user is None:
        raise HTTPException(status_code=401, detail="未登录或登录已过期")
    return user
