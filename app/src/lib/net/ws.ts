/**
 * 统一 WebSocket 服务层（唯一实时通道）。
 *
 * 职责：
 * - 建立连接：/ws?token=<access_token>（WebView 无法自定义 WS 头，走查询参数）
 * - JWT 鉴权失败（服务端 close code 4401）：自动刷新 Token 后重连；
 *   刷新失败 → 广播 auth:expired（上层引导重新登录），停止重连
 * - 心跳：每 25s 发 {"type":"ping"}（服务端 70s 收不到消息会主动断开）
 * - 断线检测：35s 未收到任何消息（含 pong）→ 主动断开走重连
 * - 自动重连：指数退避 1s → 2s → 4s → 8s → 15s（上限）
 * - 消息解析 + 事件路由：业务模块通过 on(type, handler) 订阅，
 *   禁止 game/room/chat 模块自行创建 WebSocket 或互相直改状态
 *
 * 服务器事件（下行）：connected / pong / room:state / room:invite /
 * snapshot / sfx / chat:message / chat:history / friends:update / error
 * 客户端上行：ping / room:ready / room:start / room:leave / room:invite /
 * room:invite_respond / chat:send / game:action
 */
import { getServerUrl } from "./config";
import { tryRefresh } from "./api";
import { loadAuth } from "./tokens";

export type WsState = "idle" | "connecting" | "open" | "reconnecting";

export interface ServerEvent {
  type: string;
  [key: string]: unknown;
}

type Handler = (msg: ServerEvent) => void;
type StateListener = (state: WsState) => void;

const HEARTBEAT_MS = 25_000;
const SILENCE_TIMEOUT_MS = 35_000;
const MAX_BACKOFF_MS = 15_000;

class WsManager {
  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<Handler>>();
  private stateListeners = new Set<StateListener>();
  private hbTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  private manualClose = false;
  private refreshing = false;
  private lastMessageAt = 0;
  private state: WsState = "idle";

  /* ------------------------------ 订阅 ------------------------------ */

  /** 按事件类型订阅；返回退订函数。type = "*" 订阅全部事件（调试用）。 */
  on(type: string, handler: Handler): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  onState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  getState(): WsState {
    return this.state;
  }

  /* ------------------------------ 连接 ------------------------------ */

  /** 建立连接（已配置服务器且有凭据时）；重复调用安全。 */
  connect(): void {
    if (!getServerUrl() || !loadAuth()) return;
    if (this.state === "open" || this.state === "connecting") return;
    this.manualClose = false;
    this.open();
  }

  /** 手动断开：停止心跳且不再重连（登出/切服务器时调用）。 */
  disconnect(): void {
    this.manualClose = true;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        /* 忽略 */
      }
      this.ws = null;
    }
    this.setState("idle");
  }

  /** 上行消息；未连接时返回 false（调用方自行决定是否提示）。 */
  send(obj: unknown): boolean {
    if (this.ws && this.state === "open") {
      try {
        this.ws.send(JSON.stringify(obj));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  /* ------------------------------ 内部 ------------------------------ */

  private open(): void {
    const auth = loadAuth();
    const base = getServerUrl();
    if (!auth || !base) {
      this.setState("idle");
      return;
    }
    const wsBase = base.replace(/^http/, "ws");
    const url = `${wsBase}/ws?token=${encodeURIComponent(auth.access_token)}`;
    this.setState("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    this.lastMessageAt = Date.now();

    ws.onopen = () => {
      this.attempts = 0;
      this.setState("open");
      this.startHeartbeat();
    };

    ws.onmessage = (ev: MessageEvent) => {
      this.lastMessageAt = Date.now();
      let msg: ServerEvent | null = null;
      try {
        msg = JSON.parse(String(ev.data)) as ServerEvent;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== "string") return;
      this.dispatch(msg);
    };

    ws.onclose = (ev: CloseEvent) => {
      this.stopHeartbeat();
      if (this.ws === ws) this.ws = null;
      if (this.manualClose) {
        this.setState("idle");
        return;
      }
      if (ev.code === 4401) {
        void this.reconnectAfterRefresh();
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      /* onclose 会跟随触发，统一在那里处理 */
    };
  }

  /** Access Token 无效：刷新后重连；失败则广播 auth:expired。 */
  private async reconnectAfterRefresh(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    this.setState("reconnecting");
    const ok = await tryRefresh();
    this.refreshing = false;
    if (ok) {
      this.open();
    } else {
      this.dispatch({ type: "auth:expired" });
      this.setState("idle");
    }
  }

  private scheduleReconnect(): void {
    if (this.manualClose) return;
    this.setState("reconnecting");
    const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(this.attempts, 4));
    this.attempts += 1;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.hbTimer = setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      // 断线检测：太久没有任何下行（含 pong）→ 连接已僵死，强制重连
      if (Date.now() - this.lastMessageAt > SILENCE_TIMEOUT_MS) {
        try {
          ws.close();
        } catch {
          /* 忽略 */
        }
        return;
      }
      try {
        ws.send(JSON.stringify({ type: "ping" }));
      } catch {
        /* onclose 会处理重连 */
      }
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat(): void {
    if (this.hbTimer !== null) {
      clearInterval(this.hbTimer);
      this.hbTimer = null;
    }
  }

  private dispatch(msg: ServerEvent): void {
    const set = this.handlers.get(msg.type);
    if (set) {
      for (const h of [...set]) {
        try {
          h(msg);
        } catch (e) {
          console.error("[ws] handler error", msg.type, e);
        }
      }
    }
  }

  private setState(state: WsState): void {
    if (this.state === state) return;
    this.state = state;
    for (const l of [...this.stateListeners]) {
      try {
        l(state);
      } catch {
        /* 忽略 */
      }
    }
  }
}

/** 全局唯一实例（单连接）。 */
export const wsManager = new WsManager();
