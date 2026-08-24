"""好友路由：列表 / 申请 / 待处理申请 / 接受 / 拒绝。"""
from fastapi import APIRouter, Depends, HTTPException

from models.schemas import FriendRequestReq, RespondReq
from routers.deps import require_user
from services import friend_service
from services.room_service import manager as room_manager
from ws_hub import hub

router = APIRouter(prefix="/api/friends", tags=["friends"])


@router.get("")
def list_friends(user: dict = Depends(require_user)):
    friends = friend_service.list_friends(user["id"], hub.online_ids(), room_manager)
    return {"friends": friends}


@router.get("/requests")
def list_requests(user: dict = Depends(require_user)):
    return {"requests": friend_service.list_requests(user["id"])}


@router.post("/requests")
def create_request(req: FriendRequestReq, user: dict = Depends(require_user)):
    to_uid = int(req.userId)
    try:
        friend_service.create_request(user["id"], to_uid)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"ok": True}


@router.post("/requests/{request_id}/respond")
def respond(request_id: int, req: RespondReq, user: dict = Depends(require_user)):
    try:
        friend_service.respond_request(user["id"], request_id, req.accept)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"ok": True}
