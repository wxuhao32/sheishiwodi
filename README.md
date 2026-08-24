# 谁是卧底 · 联机版

> 横屏 4 人在线「谁是卧底」。描述、推理、投票，找出那个拿了不同词语的人。
> React 19 + Capacitor（Android 客户端） / Python FastAPI + WebSocket（服务端） / Cloudflare Tunnel（一键公网）。
>
> `Shei Shi Wo Di` — A 4-player online Undercover game. Talk, lie, vote, survive.

---

## ✨ 主要功能

- 🎭 **经典 4 人玩法** — 1 个卧底 + 3 个平民，每人拿到相似但不同的词语
- 💬 **发言 / 倒计时** — 60s 发言限时，超时自动跳过；服务端权威计时，断线也不卡
- 🗳️ **投票 / 平票** — 60s 投票窗口；平票明确展示，所有人 confirm 后进入下一轮
- 🔁 **复盘 / 再来一局** — 复盘时揭晓全部身份；任意存活玩家可发起 play_again
- 👥 **好友系统** — 加好友 / 在线状态 / 60s 邀请房间
- 🎙️ **WebRTC 语音** — 房内 4 人全网状 P2P 语音，自动静音占位音轨解决 Android WebView 单向无声
- 📱 **横屏适配** — Capacitor 打包 Android，`screen-orientation=landscape`，沉浸式全屏
- 🌐 **一键公网** — `start.bat` 自动起本地服务 + Cloudflare Tunnel，URL 自动复制到剪贴板
- 🪶 **轻量后端** — 单文件 SQLite + 内存房间状态，单机能扛几百人同时在线

---

## 🧱 技术栈

### 客户端 `app/`
| 层 | 选型 |
|---|---|
| 框架 | React 19 + TypeScript 5.7 |
| 构建 | Vite 8 + `@tailwindcss/vite` (Tailwind v4) |
| 路由 | TanStack Router + TanStack Start |
| 状态 | Zustand 5 |
| 数据 | TanStack Query 5 |
| 表单 | react-hook-form + zod |
| UI | Radix UI primitives + lucide-react + vaul + cmdk + sonner |
| 样式 | Tailwind v4 + tw-animate-css |
| 移动 | Capacitor 8（Android 端打包） |
| 实时 | 原生 WebSocket + 心跳 |
| 语音 | WebRTC RTCPeerConnection（全网状 P2P，signaling 经服务端） |

### 服务端 `server/`
| 层 | 选型 |
|---|---|
| Web 框架 | FastAPI ≥ 0.115 |
| ASGI | uvicorn[standard] |
| 数据库 | SQLite（WAL 模式，单连接 + 写锁） |
| 鉴权 | Argon2id 密码哈希 + JWT (HS256) |
| 实时 | FastAPI WebSocket（统一事件路由） |
| 调度 | asyncio + 自实现房间/对局状态机 |
| 部署 | 本地 `0.0.0.0:8000` + Cloudflare Tunnel（`tunnel/cloudflared.exe`） |

---

## 📁 目录结构

```
.
├── app/                          # 前端（React 19 + Capacitor）
│   ├── android/                  # Android 原生工程（Capacitor 产出）
│   ├── public/                   # 静态资源
│   ├── scripts/                  # 构建/测试脚本（含 PWA 中间件）
│   ├── migrations/               # 客户端数据库迁移（SQL）
│   ├── server/                   # TanStack Start 服务端中间件
│   │   └── middleware/
│   │       └── grok-pwa.ts       # PWA / OG / 安装页 注入
│   ├── src/
│   │   ├── components/           # 通用 UI 组件（game / ui）
│   │   ├── features/             # 按业务切分（auth/chat/friends/game/...）
│   │   ├── lib/
│   │   │   ├── game/             # 游戏核心：协议、mock/online session、词库
│   │   │   ├── multiplayer/      # WebRTC P2P
│   │   │   ├── voice/            # 语音通道 / 信令
│   │   │   ├── auth/             # 客户端鉴权
│   │   │   └── timer/            # 倒计时 hook
│   │   ├── routes/               # 路由（文件式）
│   │   ├── router.tsx
│   │   └── styles.css
│   ├── capacitor.config.ts
│   ├── package.json
│   └── vite.config.ts
│
├── server/                       # 后端（FastAPI + SQLite）
│   ├── data/                     # ⛔ 运行时数据（已 .gitignore，不入库）
│   │   ├── undercover.db         # SQLite 数据库（含 user 数据）
│   │   ├── undercover.db-wal
│   │   └── requests.log
│   ├── models/
│   │   └── schemas.py
│   ├── routers/                  # FastAPI 路由
│   │   ├── auth.py               # /api/auth  注册 / 登录 / refresh
│   │   ├── users.py              # /api/users
│   │   ├── friends.py            # /api/friends
│   │   └── rooms.py              # /api/rooms
│   ├── services/                 # 业务逻辑
│   │   ├── auth_service.py
│   │   ├── friend_service.py
│   │   ├── room_service.py       # 房间状态机
│   │   ├── game_service.py       # 对局状态机（服务端权威）
│   │   └── websocket_service.py  # 统一 WS 事件路由
│   ├── tunnel/                   # Cloudflare Tunnel
│   │   ├── cloudflared.exe       # ⛔ 二进制（已 .gitignore）
│   │   ├── download_cloudflared.bat
│   │   ├── start_tunnel.py
│   │   ├── tunnel_config.json    # ⛔ 含公网 URL（已 .gitignore）
│   │   └── cloudflared.log       # ⛔ 运行日志
│   ├── tests/                    # e2e / 端到端测试
│   ├── config.py                 # 全部配置集中管理
│   ├── db.py                     # SQLite + schema
│   ├── security.py
│   ├── ws_hub.py                 # WebSocket 连接中心
│   ├── words.py                  # 词库（与客户端保持一致）
│   ├── main.py                   # FastAPI 入口
│   ├── run.py                    # uvicorn 启动器
│   ├── start.bat                 # ⭐ Windows 一键启动（本地 + Tunnel）
│   └── requirements.txt
│
├── .gitignore
└── README.md
```

> ⛔ 标出的目录/文件 **不会** 进入 git：运行时数据、user 数据、密钥、二进制、日志、xAI 沙箱脚手架（`.grok/`）等。

---

## 🚀 快速开始

### 0. 环境要求

- Node.js ≥ 20
- Python ≥ 3.10
- Android Studio（可选，仅当需要出 APK）
- Windows 10/11（`start.bat` 一键脚本依赖 cmd 语法；Linux/Mac 自行 `python run.py` + `cloudflared`）

### 1. 启动后端

#### Windows（推荐一键）
```bat
cd server
start.bat
```
`start.bat` 会：
1. 检查/创建 `.venv`
2. 安装 `requirements.txt` 依赖
3. 初始化 SQLite（首次自动建表 + 老库迁移）
4. 检查 `tunnel/cloudflared.exe`，缺则下载
5. 新窗口启动本地服务 `http://127.0.0.1:8000`
6. 在当前窗口起 Cloudflare Tunnel，公网 URL 自动写入剪贴板

#### 跨平台手动
```bash
cd server
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -c "import db; db.init_db()"
python run.py                       # http://0.0.0.0:8000
```

> 环境变量：
> - `UC_HOST` / `UC_PORT`（默认 `0.0.0.0:8000`）
> - `UC_SECRET_KEY`（不设则首次启动自动生成并写到 `server/.secret_key`）
> - `UC_ACCESS_MINUTES`（默认 120）/ `UC_REFRESH_DAYS`（默认 30）
> - `UC_DEBUG`（`0`/`1`，默认 `1`）

### 2. 启动前端

```bash
cd app
npm install
npm run dev                         # http://0.0.0.0:8080
```

打开浏览器（建议 Chrome 横屏），进入主页：
- **本地单人**：Home → 直接开始 4 机器人 demo
- **联机**：Home → 登录 / 注册 → 4 人联机入口 → 创建/加入房间

> 默认 API base：本地 `http://127.0.0.1:8000`。改成公网 URL 时，进入 个人中心 → 在线服务器，粘贴 `start.bat` 复制到剪贴板的 `https://xxx.trycloudflare.com`。

### 3. 打包 Android

```bash
cd app
npm run build                       # 产物到 .vercel/output/static
npx cap sync android
npx cap open android                # Android Studio 打开
# Build → Generate Signed Bundle / APK
```

`capacitor.config.ts` 已配置 `webDir: '.vercel/output/static'`、沉浸式 SystemBars、横屏锁定。

---

## 🎮 玩法说明

| 角色 | 人数 | 词语 |
|---|---|---|
| 平民 | 3 | A（例如：牛奶） |
| 卧底 | 1 | B（例如：豆浆） |

**每局流程**（服务端驱动）：

```
identity  →  speak  →  vote  →  tally  →  eliminate  →  gameover
   10s       60s       60s      —         —             —
```

1. **identity 身份确认（10s 强制）**
   - 房主起手 → 4 张身份牌同时翻开，每张只对本人显示自己的词
   - 10s 强制展示：未满 10s 一律禁止 `identity_done`（150ms 网络容差）
   - 服务端另起 60s 全局兜底定时器，防止断线卡死
2. **speak 发言（每玩家 60s）**
   - 按座位轮次，超时自动跳过（确认按 3 票视作通过）
   - 全部 `hasConfirmed` 后进入投票
3. **vote 投票（60s）**
   - 每人 1 票给存活玩家（不能投自己、不能投死者）
   - 超时未投 = 弃权；平票明确显示
4. **tally 唱票**
   - 全部 `confirm` 后服务端统一结算：最多票者淘汰
5. **eliminate 淘汰**
   - 淘汰玩家断麦，公开身份 → 房主确认 → 下一轮
6. **gameover 复盘**
   - 全部存活 = 平民胜；卧底被投 = 平民胜；卧底撑到仅剩 2 人 = 卧底胜
   - 复盘时下发全部 `identities` + `civilianWord` + `undercoverWord`
   - 任一存活玩家可发起 `play_again`，凑齐 4 人重新开始

**客户端无状态机** — 所有阶段由服务端统一推进；客户端只负责展示和发指令，参考 `app/src/lib/game/protocol.ts` 的 `ClientMessage` / `ServerMessage`。

---

## 🔌 HTTP / WebSocket 协议

### REST
| Method | Path | 说明 |
|---|---|---|
| `POST` | `/api/auth/register` | 注册（返回 access/refresh） |
| `POST` | `/api/auth/login` | 登录 |
| `POST` | `/api/auth/refresh` | 刷新 access |
| `GET` | `/api/users/me` | 当前用户 |
| `PATCH` | `/api/users/me` | 改昵称/头像 |
| `GET` | `/api/friends` | 好友列表（含在线状态） |
| `POST` | `/api/friends/request` | 发好友申请 |
| `POST` | `/api/friends/respond` | 接受/拒绝 |
| `POST` | `/api/rooms` | 创建房间 |
| `POST` | `/api/rooms/join` | 加入（按 code） |
| `GET` | `/api/rooms/current` | 我的当前房间 |
| `GET` | `/api/health` | 健康检查 |

### WebSocket
```
ws://host/ws?token=<access_token>
```
统一事件路由，payload `{type, ...}`，类型见 `server/services/websocket_service.py` 和客户端 `app/src/lib/game/protocol.ts`。

鉴权：连接时携带 `?token=<access_token>`，无 token / 无效 → close 4401，客户端用 refresh 静默重连。

心跳：客户端每 25s 发 `{"type":"ping"}`，服务端回 `{"type":"pong"}`；70s 收不到任何消息 → 服务端主动断开。

---

## 🔐 安全 / 隐私

- 密码用 **Argon2id** 哈希（`argon2-cffi`），盐自动
- JWT 默认 2h access + 30d refresh；refresh token 入库哈希，**支持撤销**
- 房间/对局权威在服务端，**客户端永远拿不到别人的身份**（直到 gameover）
- WebRTC P2P 语音：游戏数据走服务端，**语音走点对点**（signaling 仍过服务端）

### ⛔ 数据不上传

`.gitignore` 已硬性排除：

- `server/data/` — SQLite 数据库（**含 user 数据**）、运行日志
- `server/.secret_key` — JWT 签名密钥
- `server/tunnel/cloudflared.exe`、`cloudflared.log`、`tunnel_config.json` — 二进制 / 含公网 URL
- `app/.grok/`、`app/.tanstack/`、`app/screenshots/`、`app/artifacts/` — xAI 沙箱脚手架 + 本地截图
- `app/android/app/build/`、`*.apk`、`.vercel/`、`dist/`、`node_modules/`、`.venv/`、`__pycache__/` 等

> Clone 下来后，**首次启动会自动建表 + 自动生成密钥**，你只管玩。

---

## 🧪 测试

```bash
# 后端
cd server
python test_e2e.py                  # 端到端
python test_full_flow.py            # 全流程
python test_voice_signal.py         # 语音信令

# 前端
cd ../app
npm test
npm run typecheck
npm run check:auth                  # 鉴权不变量检查
```

---

## 🐛 常见问题

**Q: push 后只看到 4 个文件？**
A: 第一次 push 上百个文件，如果断网续传会触发 GitHub 的非快进保护。先 `git pull --rebase` 再 push，或直接 `git push -u origin master --force-with-lease`（仅当远端没有别人提交时）。

**Q: Tunnel 一开就 530 报错？**
A: 关掉 VPN / Clash 的 TUN 模式，Cloudflare 数据通道在 TUN 模式下会被拦截。`start.bat` 启动前会主动提醒。

**Q: Android 真机 WebRTC 听不到对方？**
A: 这是已修复的 v9.132 同款 bug（commit `f7a6c4b` / `7a7aae1` / `3ab1659`）：
1. 未开麦时 sender 无音轨 → `createAnswer` 降级 recvonly → 开麦后 RTP 永不发送。**用静音占位音轨保持 SDP `sendrecv`**
2. answerer 先开麦后收 offer → `receiver.track` 未就绪 → `find` 失败漏挂音轨。**改用第一个 `transceiver`**
3. ontrack `streams` 为空时 → **自建聚合流兜底** + onunmute 重绑播放 + ICE connected 从 receivers 重建

**Q: 数据库里能看到别人明文密码吗？**
A: 不能。`users.password_hash` 是 Argon2id 哈希，没有 salt 也几乎不可逆。

---

## 📝 License

MIT — 见 [LICENSE](LICENSE)（如未提供，按 MIT 处理）。
