import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

/* ------------------------------------------------------------------ */
/* 类型                                                                */
/* ------------------------------------------------------------------ */

/** Chromium VirtualKeyboard API 的最小类型面（lib.dom 未内置时兜底） */
interface VirtualKeyboardLike {
  overlaysContent: boolean;
  readonly boundingRect: { readonly height: number };
  addEventListener(type: "geometrychange", listener: () => void): void;
}

interface KeyboardState {
  visible: boolean;
  /** 键盘高度（CSS 像素） */
  height: number;
}

/* ------------------------------------------------------------------ */
/* 全局键盘状态（唯一数据源）                                          */
/* ------------------------------------------------------------------ */

export const useKeyboardStore = create<KeyboardState>(() => ({
  visible: false,
  height: 0,
}));

function applyKeyboardHeight(height: number) {
  const h = Math.max(0, Math.round(height));
  useKeyboardStore.setState({ visible: h > 0, height: h });
  document.documentElement.style.setProperty("--ime-inset", `${h}px`);
}

function isTextEntry(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && el.matches("input, textarea");
}

/* ------------------------------------------------------------------ */
/* 初始化（应用挂载时调用一次）                                        */
/* ------------------------------------------------------------------ */

let initialized = false;

/**
 * IME / 软键盘 Insets 统一入口，配合 Android 清单里的
 * windowSoftInputMode="adjustNothing"：
 *
 * 键盘弹出时窗口尺寸完全不变（横屏布局零变形、状态栏不重现），
 * 键盘仅悬浮覆盖窗口底部，由本模块把真实键盘高度同步给 Web 层：
 *
 * - 主路径：VirtualKeyboard API（Chromium 94+，Android WebView 内置），
 *   geometrychange 提供精确键盘高度
 * - 兜底：老内核无 VK API 时，用「输入框聚焦 ≈ 键盘弹出」估算高度
 *
 * 消费方式：
 * - useKeyboardStore() —— React 组件订阅键盘高度
 * - useKeyboardReveal() —— 内容区键盘避让（推荐）
 * - CSS 变量 --ime-inset（:root 上，供样式直接引用）
 */
export function initKeyboardInsets(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  let vkReported = false;

  const vk = (
    navigator as Navigator & { virtualKeyboard?: VirtualKeyboardLike }
  ).virtualKeyboard;
  if (vk) {
    // 键盘悬浮于内容之上；配合 adjustNothing，窗口与 WebView 均不缩放
    vk.overlaysContent = true;
    vk.addEventListener("geometrychange", () => {
      vkReported = true;
      applyKeyboardHeight(vk.boundingRect.height);
    });
  }

  // 兜底估算：仅当 VK API 缺失或从未上报时生效
  const estimate = () => Math.min(Math.round(window.innerHeight * 0.5), 280);

  window.addEventListener("focusin", (e) => {
    if (!vkReported && isTextEntry(e.target)) applyKeyboardHeight(estimate());
  });
  window.addEventListener("focusout", () => {
    if (vkReported) return;
    // 延迟判定：焦点在输入框之间切换不算键盘收起
    window.setTimeout(() => {
      if (!vkReported && !isTextEntry(document.activeElement)) {
        applyKeyboardHeight(0);
      }
    }, 120);
  });
}

/* ------------------------------------------------------------------ */
/* 键盘避让 Hook                                                       */
/* ------------------------------------------------------------------ */

/**
 * 键盘避让：把返回的 ref 挂在「需要避让的内容区」上。
 *
 * 键盘弹出时，仅对该内容区施加最小 translateY，把焦点输入框送到
 * 键盘上方的可视区；键盘收起后位移清零、布局完全恢复。
 * AppBar / 标题等放在 ref 元素之外即可保持钉住不动。
 *
 * 注意：ref 元素自身不能带 screen-enter 这类 transform 动画
 * （CSS 动画会压住内联 transform），动画请放在外层或子元素上。
 */
export function useKeyboardReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const content = ref.current;
    if (!content) return;

    content.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
    /** 当前已上移的像素数 */
    let shift = 0;

    const update = () => {
      const { height } = useKeyboardStore.getState();
      const active = document.activeElement;
      const focused = active instanceof HTMLElement && content.contains(active);

      if (height <= 0 || !focused) {
        shift = 0;
        content.style.transform = "";
        return;
      }

      // 还原到「未位移」时输入框的底边位置
      const rect = active.getBoundingClientRect();
      const bottom = rect.bottom + shift;
      // 键盘上沿再留 28px 安全边距
      const limit = window.innerHeight - height - 28;
      const next = Math.max(0, bottom - limit);

      shift = next;
      content.style.transform = next > 0 ? `translateY(${-next}px)` : "";
    };

    // 键盘打开时焦点已在输入框上，稍等高度就绪再避让
    const onFocusIn = () => window.setTimeout(update, 60);
    const unsubscribe = useKeyboardStore.subscribe(update);

    content.addEventListener("focusin", onFocusIn);
    return () => {
      unsubscribe();
      content.removeEventListener("focusin", onFocusIn);
      content.style.transform = "";
      content.style.transition = "";
    };
  }, []);

  return ref;
}

/**
 * 面板级键盘避让：把返回的 ref 挂在「自包含的输入面板」上
 * （如游戏内聊天面板）。
 *
 * 仅当焦点输入框位于该面板内部时，返回值 inset 才为键盘高度，
 * 否则恒为 0 —— 调用方用它调整面板自身的 bottom/位置，
 * 面板外的页面结构完全不受影响。键盘收起后 inset 归零，布局复原。
 */
export function usePanelImeInset<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const evaluate = (height: number) => {
      const root = ref.current;
      const active = document.activeElement;
      const focused =
        !!root && active instanceof HTMLElement && root.contains(active);
      setInset(height > 0 && focused ? height : 0);
    };

    // 键盘高度变化 / 焦点移入移出面板时都重新评估
    const unsubscribe = useKeyboardStore.subscribe((s) => evaluate(s.height));
    const onFocusChange = () => evaluate(useKeyboardStore.getState().height);
    window.addEventListener("focusin", onFocusChange);
    window.addEventListener("focusout", onFocusChange);

    return () => {
      unsubscribe();
      window.removeEventListener("focusin", onFocusChange);
      window.removeEventListener("focusout", onFocusChange);
    };
  }, []);

  return [ref, inset] as const;
}

/**
 * 滚动式键盘避让：把返回的 ref 挂在「可滚动的表单内容区」上。
 *
 * 与 useKeyboardReveal（transform 位移）不同，本 Hook 完全不改布局：
 * 键盘弹出时（adjustNothing，键盘仅悬浮覆盖窗口底部），若焦点输入框
 * 落在键盘遮挡区内，仅平滑滚动该容器让输入框回到可视区。
 *
 * 适用场景：表单上方有必须保持固定的重要控件（如登录/注册的
 * 模式切换按钮）——transform 位移会把整个内容区抬起来覆盖它们，
 * 而滚动只会改变滚动位置，任何兄弟区域的布局纹丝不动。
 * 键盘收起后布局天然恢复（从未改变），无需回滚。
 */
export function useImeScroll<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;

    const update = () => {
      const { height } = useKeyboardStore.getState();
      const active = document.activeElement;
      if (
        height <= 0 ||
        !(active instanceof HTMLElement) ||
        !container.contains(active)
      ) {
        return;
      }
      // 输入框底边低于「键盘上沿 - 安全边距」时，滚动容器使其可见
      const rect = active.getBoundingClientRect();
      const limit = window.innerHeight - height - 24;
      if (rect.bottom <= limit) return;
      const overflow = rect.bottom - limit;
      container.scrollTo({
        top: container.scrollTop + overflow,
        behavior: "smooth",
      });
    };

    const onFocusIn = () => window.setTimeout(update, 80);
    const unsubscribe = useKeyboardStore.subscribe(update);

    container.addEventListener("focusin", onFocusIn);
    return () => {
      unsubscribe();
      container.removeEventListener("focusin", onFocusIn);
    };
  }, []);

  return ref;
}
