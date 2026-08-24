"""用户搜索路由。"""
from fastapi import APIRouter, Depends, Query

from services import friend_service
from routers.deps import require_user

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("/search")
def search(q: str = Query(default=""), user: dict = Depends(require_user)):
    return {"users": friend_service.search_users(user["id"], q)}
