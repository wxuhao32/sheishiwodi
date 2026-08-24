/**
 * 账号凭据持久化：Access Token + Refresh Token + 用户信息。
 *
 * - Access Token 短期有效（REST Bearer / WS ?token=）
 * - Refresh Token 旋转式（服务器旧 token 一次性），仅存本机 localStorage
 * - 清除即视为登出
 */
const AUTH_KEY = "undercover-auth-v1";

export interface NetUser {
  /** 服务器数字 id（字符串形式） */
  id: string;
  /** 全局唯一 6 位数字 ID（好友搜索/身份识别用） */
  uid6?: string;
  /** 登录账号（唯一，用于登录） */
  username: string;
  /** 展示昵称 */
  name: string;
  /** 头像 id：ning/lin/man/bei */
  avatar: string;
}

export interface AuthBlob {
  user: NetUser;
  access_token: string;
  refresh_token: string;
}

export function loadAuth(): AuthBlob | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthBlob>;
    if (!parsed.user || !parsed.access_token || !parsed.refresh_token) {
      return null;
    }
    // 历史版本服务器返回的 id 是 JSON 数字：归一化为字符串（旧缓存自动修复，
    // 不因类型不符而误判凭证无效——参考 CET4Prep 的宽松校验思路）
    if (typeof parsed.user.id === "number") {
      parsed.user.id = String(parsed.user.id);
    }
    if (typeof parsed.user.id !== "string") return null;
    return parsed as AuthBlob;
  } catch {
    return null;
  }
}

export function saveAuth(auth: AuthBlob): void {
  if (typeof window === "undefined") return;
  // id 归一化为字符串，与 friends/rooms 接口的 id 类型保持一致
  const normalized: AuthBlob = {
    ...auth,
    user: { ...auth.user, id: String(auth.user.id) },
  };
  window.localStorage.setItem(AUTH_KEY, JSON.stringify(normalized));
}

/** 仅更新 user 字段（例如改名后）。 */
export function updateAuthUser(user: NetUser): void {
  const auth = loadAuth();
  if (auth) saveAuth({ ...auth, user });
}

export function clearAuth(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(AUTH_KEY);
}
