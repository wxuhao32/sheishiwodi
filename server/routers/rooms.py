"""房间路由：创建 / 加入（准备、开始、离开、邀请走 WebSocket 实时通道）。"""
from fastapi import APIRouter, Depends, HTTPException

from models.schemas import JoinRoomReq
from routers.deps import require_user
from services.room_service import manager as room_manager

router = APIRouter(prefix="/api/rooms", tags=["rooms"])


@router.post("")
def create_room(user: dict = Depends(require_user)):
    room = room_manager.create_room(user)
    return {"room": room_manager.room_view(room, user["id"])}


@router.post("/join")
def join_room(req: JoinRoomReq, user: dict = Depends(require_user)):
    try:
        room = room_manager.join_room(user, (req.code or "").strip().upper())
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"room": room_manager.room_view(room, user["id"])}


@router.get("/current")
def current_room(user: dict = Depends(require_user)):
    room = room_manager.room_of(user["id"])
    if room is None:
        return {"room": None}
    return {"room": room_manager.room_view(room, user["id"])}
