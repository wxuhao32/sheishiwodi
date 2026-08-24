/**
 * 统一 REST 客户端（唯一 HTTP 出口）。
 *
 * - 自动附带 Bearer Access Token
 * - 401 时用 Refresh Token 刷新（单飞：并发请求共享同一次刷新）并重试一次
 * - 刷新失败 → 清除本地登录态，抛 UnauthorizedError（上层引导重新登录）
 * - 未配置服务器地址 → 抛 ApiError(0)
 *
 * 业务模块只调用 authApi / friendsApi / usersApi / roomsApi，
 * 禁止自行 fetch 服务器地址。
 */
import { getServerUrl } from "./config";
import {
  clearAuth,
  loadAuth,
  saveAuth,
  type AuthBlob,
  type NetUser,
} from "./tokens";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export class UnauthorizedError extends ApiError {
  constructor() {
    super(401, "登录已过期，请重新登录");
  }
}

interface TokenResponse {
  user: NetUser;
  access_token: string;
  refresh_token: string;
}

/* ------------------------------------------------------------------ */
/* Token 刷新（单飞）                                                   */
/* ------------------------------------------------------------------ */

let refreshPromise: Promise<boolean> | null = null;

/** 尝试用 Refresh Token 换新凭据；成功返回 true（并发调用共享一次）。 */
export function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const auth = loadAuth();
      if (!auth) return false;
      try {
        const data = await rawRequest<TokenResponse>("POST", "/api/auth/refresh", {
          refresh_token: auth.refresh_token,
        });
        saveAuth({
          user: data.user,
          access_token: data.access_token,
          refresh_token: data.refresh_token,
        });
        return true;
      } catch {
        clearAuth();
        return false;
      } finally {
        // 异步清空：本轮并发的 401 都拿到同一个 Promise
        setTimeout(() => {
          refreshPromise = null;
        }, 0);
      }
    })();
  }
  return refreshPromise;
}

/* ------------------------------------------------------------------ */
/* 底层请求                                                             */
/* ------------------------------------------------------------------ */

async function rawRequest<T>(
  method: string,
  path: string,
  body?: unknown,
  skipAuth = false,
): Promise<T> {
  const base = getServerUrl();
  if (!base) throw new ApiError(0, "未配置服务器地址");
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (!skipAuth) {
    const auth = loadAuth();
    if (auth?.access_token) {
      headers.Authorization = `Bearer ${auth.access_token}`;
    }
  }
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "无法连接服务器，请检查网络或服务器地址");
  }
  if (!res.ok) {
    let detail = "";
    try {
      const j = (await res.json()) as { detail?: string; message?: string };
      detail = j.detail || j.message || "";
    } catch {
      /* 非 JSON 错误体 */
    }
    throw new ApiError(res.status, detail || `请求失败 (${res.status})`);
  }
  return (await res.json()) as T;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  let res: T;
  try {
    res = await rawRequest<T>(method, path, body);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && loadAuth()) {
      // Access Token 过期 → 刷新后重试一次
      const ok = await tryRefresh();
      if (!ok) throw new UnauthorizedError();
      return rawRequest<T>(method, path, body);
    }
    throw e;
  }
  return res;
}

/* ------------------------------------------------------------------ */
/* 类型定义（与服务端 routers 对应）                                      */
/* ------------------------------------------------------------------ */

export interface FriendDTO {
  id: string;
  uid6?: string;
  username: string;
  name: string;
  avatar: string;
  status: "online" | "in-game" | "offline";
}

export interface SearchedUserDTO {
  id: string;
  uid6?: string;
  username: string;
  name: string;
  avatar: string;
  relation: "none" | "pending_out" | "pending_in" | "friend";
}

export interface FriendRequestDTO {
  id: number;
  from: { id: string; uid6?: string; username: string; name: string; avatar: string };
  createdAt: string;
}

export interface RoomPlayerDTO {
  id: string;
  uid6?: string;
  name: string;
  avatar: string;
  isHost: boolean;
  isMe: boolean;
  isReady: boolean;
  online: boolean;
}

export interface RoomDTO {
  code: string;
  isHost: boolean;
  status: "waiting" | "playing";
  players: RoomPlayerDTO[];
  /** 房主视角：被邀请人 id -> sent */
  invites: Record<string, string>;
  myReady: boolean;
}

/* ------------------------------------------------------------------ */
/* 业务 API                                                             */
/* ------------------------------------------------------------------ */

export const authApi = {
  register(
    username: string,
    nickname: string,
    password: string,
  ): Promise<TokenResponse> {
    return rawRequest<TokenResponse>(
      "POST",
      "/api/auth/register",
      { username, nickname, password },
      true,
    );
  },
  login(username: string, password: string): Promise<TokenResponse> {
    return rawRequest<TokenResponse>(
      "POST",
      "/api/auth/login",
      { username, password },
      true,
    );
  },
  logout(): Promise<void> {
    const auth = loadAuth();
    if (!auth) return Promise.resolve();
    // 尽力撤销 Refresh Token；本地凭据无论如何都清除
    return rawRequest("POST", "/api/auth/logout", {
      refresh_token: auth.refresh_token,
    })
      .catch(() => undefined)
      .then(() => clearAuth());
  },
  me(): Promise<{ user: NetUser }> {
    return request<{ user: NetUser }>("GET", "/api/auth/me");
  },
};

export const friendsApi = {
  list(): Promise<{ friends: FriendDTO[] }> {
    return request<{ friends: FriendDTO[] }>("GET", "/api/friends");
  },
  requests(): Promise<{ requests: FriendRequestDTO[] }> {
    return request<{ requests: FriendRequestDTO[] }>("GET", "/api/friends/requests");
  },
  send(userId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>("POST", "/api/friends/requests", { userId });
  },
  respond(requestId: number, accept: boolean): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(
      "POST",
      `/api/friends/requests/${requestId}/respond`,
      { accept },
    );
  },
};

export const usersApi = {
  search(q: string): Promise<{ users: SearchedUserDTO[] }> {
    return request<{ users: SearchedUserDTO[] }>(
      "GET",
      `/api/users/search?q=${encodeURIComponent(q)}`,
    );
  },
};

export const roomsApi = {
  create(): Promise<{ room: RoomDTO }> {
    return request<{ room: RoomDTO }>("POST", "/api/rooms");
  },
  join(code: string): Promise<{ room: RoomDTO }> {
    return request<{ room: RoomDTO }>("POST", "/api/rooms/join", { code });
  },
  current(): Promise<{ room: RoomDTO | null }> {
    return request<{ room: RoomDTO | null }>("GET", "/api/rooms/current");
  },
};

/** 保存登录/注册/刷新返回的凭据。 */
export function saveTokens(data: TokenResponse): AuthBlob {
  const auth: AuthBlob = {
    user: data.user,
    access_token: data.access_token,
    refresh_token: data.refresh_token,
  };
  saveAuth(auth);
  return auth;
}
