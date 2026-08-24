import { create } from "zustand";

/**
 * 顶层导航模块。
 *
 * 依赖方向（单向，禁止反向引用）：
 *   navigation（本模块，无依赖）
 *     ← features/*（页面）
 *     ← lib/social（联机状态：登录后跳转、开房间进入房间页）
 *     ← lib/game（开局进入游戏视图、退出回首页）
 *
 * 游戏内部屏幕（lobby/identity/play/vote/...）由 game store 的
 * `screen` 管理，仅在 view === "game" 时渲染。
 */

export type AppView = "home" | "auth" | "profile" | "mp-home" | "room" | "game";

/** 登录成功后的去向 */
export type AuthReturn = Exclude<AppView, "auth">;

interface NavigationStore {
  view: AppView;
  authReturn: AuthReturn;
  go: (view: AppView) => void;
  /** 进入登录页；登录/注册成功后自动跳回 returnTo */
  openAuth: (returnTo?: AuthReturn) => void;
}

export const useNavigationStore = create<NavigationStore>((set) => ({
  view: "home",
  authReturn: "home",

  go(view) {
    set({ view });
  },

  openAuth(returnTo = "home") {
    set({ view: "auth", authReturn: returnTo });
  },
}));

/** 供 store 层（非 React 上下文）调用的命令式导航 */
export const navigate = {
  go: (view: AppView) => useNavigationStore.getState().go(view),
  openAuth: (returnTo?: AuthReturn) => useNavigationStore.getState().openAuth(returnTo),
};
