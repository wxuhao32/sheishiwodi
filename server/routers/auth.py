"""账号路由：注册 / 登录 / 刷新 / 登出 / 当前用户。"""
from fastapi import APIRouter, Depends, HTTPException

from models.schemas import LoginReq, LogoutReq, RefreshReq, RegisterReq
from routers.deps import require_user
from services import auth_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register")
def register(req: RegisterReq):
    try:
        user, tokens = auth_service.register(req.username, req.nickname, req.password)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"user": user, **tokens}


@router.post("/login")
def login(req: LoginReq):
    try:
        user, tokens = auth_service.login(req.username, req.password)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"user": user, **tokens}


@router.post("/refresh")
def refresh(req: RefreshReq):
    try:
        user, tokens = auth_service.refresh_tokens(req.refresh_token)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))
    except Exception:
        raise HTTPException(status_code=401, detail="refresh_token 无效")
    return {"user": user, **tokens}


@router.post("/logout")
def logout(req: LogoutReq):
    auth_service.logout(req.refresh_token)
    return {"ok": True}


@router.get("/me")
def me(user: dict = Depends(require_user)):
    return {"user": auth_service.public_user_row(user)}
