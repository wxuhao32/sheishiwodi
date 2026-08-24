/**
 * 服务器地址配置（真实联机）。
 *
 * Android 设备需填写运行服务器的电脑地址：
 * - 局域网：http://192.168.x.x:8000
 * - 公网（Cloudflare Tunnel）：https://xxxx.trycloudflare.com
 * 地址持久化在 localStorage，未配置时社交模块走本地演示（mock）。
 */
const SERVER_URL_KEY = "undercover-server-url";

export function getServerUrl(): string {
  if (typeof window === "undefined") return "";
  return (window.localStorage.getItem(SERVER_URL_KEY) || "").trim();
}

/** 规范化并保存；空串 = 清除配置（回到演示模式）。 */
export function setServerUrl(url: string): void {
  if (typeof window === "undefined") return;
  const v = url.trim().replace(/\/+$/, "");
  if (v) window.localStorage.setItem(SERVER_URL_KEY, v);
  else window.localStorage.removeItem(SERVER_URL_KEY);
}

export function serverConfigured(): boolean {
  return getServerUrl() !== "";
}
