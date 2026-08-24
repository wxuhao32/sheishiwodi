"""
谁是卧底联机服务器 — FastAPI 入口
- REST：/api/auth /api/users /api/friends /api/rooms /api/health
- WebSocket：/ws?token=<access_token>（统一事件路由见 services/websocket_service.py）
- SQLite 数据文件只存 server/data/，不挂载任何静态目录 → 公网无法访问数据库
"""
import asyncio
import logging
import time

from fastapi import FastAPI, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware

import config
import db
from routers import auth, friends, rooms, users
from services import auth_service
from services import websocket_service
from ws_hub import hub

logging.basicConfig(
    level=logging.DEBUG if config.DEBUG else logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

app = FastAPI(title="谁是卧底联机服务器", version="1.0.0")

# WebView / 手机浏览器跨域放开（个人项目，无 Cookie 凭据）
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------- 请求审计日志（排查 401 类问题用，写 data/requests.log） ----------

_reqlog = logging.getLogger("reqlog")
_reqlog.setLevel(logging.INFO)
_reqlog.propagate = False
_fh = logging.FileHandler(config.DATA_DIR / "requests.log", encoding="utf-8")
_fh.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
_reqlog.addHandler(_fh)


@app.middleware("http")
async def audit_log(request: Request, call_next):
    # 预检请求无需鉴权，直接放行不记日志
    if request.method == "OPTIONS":
        return await call_next(request)
    auth_header = request.headers.get("authorization", "")
    has_token = auth_header.lower().startswith("bearer ")
    user_part = ""
    if has_token:
        try:
            user = auth_service.user_from_access_token(auth_header[7:].strip())
            user_part = f"user={user['id']}({user['username']})" if user else "user=INVALID_TOKEN"
        except Exception:
            user_part = "user=INVALID_TOKEN"
    t0 = time.perf_counter()
    response = await call_next(request)
    cost_ms = (time.perf_counter() - t0) * 1000
    if request.url.path.startswith("/api/"):
        _reqlog.info(
            "%s %s%s -> %d %.0fms ip=%s %s",
            request.method,
            request.url.path,
            f"?{request.url.query}" if request.url.query else "",
            response.status_code,
            cost_ms,
            request.client.host if request.client else "?",
            user_part or ("NO_TOKEN" if request.url.path != "/api/health" else ""),
        )
    return response


@app.on_event("startup")
async def on_startup() -> None:
    db.init_db()
    websocket_service.setup()
    # 记录主事件循环：REST 线程池线程中的 hub.schedule(...) 经由它调度回异步上下文
    hub.set_loop(asyncio.get_running_loop())


@app.get("/api/health")
def health():
    return {"ok": True, "service": "undercover-server", "version": "1.0.0"}


app.include_router(auth.router)
app.include_router(users.router)
app.include_router(friends.router)
app.include_router(rooms.router)


@app.websocket("/ws")
async def ws_endpoint(websocket: WebSocket):
    await websocket_service.handle_ws(websocket)
