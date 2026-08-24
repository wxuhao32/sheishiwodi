"""共享 Pydantic 请求模型。"""
from pydantic import BaseModel


class RegisterReq(BaseModel):
    username: str
    nickname: str = ""
    password: str


class LoginReq(BaseModel):
    username: str
    password: str


class RefreshReq(BaseModel):
    refresh_token: str


class LogoutReq(BaseModel):
    refresh_token: str = ""


class FriendRequestReq(BaseModel):
    userId: int | str


class RespondReq(BaseModel):
    accept: bool


class JoinRoomReq(BaseModel):
    code: str
