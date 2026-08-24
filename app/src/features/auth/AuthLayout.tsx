import { ChevronLeft, Globe } from "lucide-react";
import { type ReactNode, useState } from "react";
import { BrandMark } from "@/components/game/BrandMark";
import { Button } from "@/components/ui/button";
import { useImeScroll } from "@/lib/keyboard/ime";
import { getServerUrl } from "@/lib/net/config";
import { useSocialStore } from "@/lib/social/store";
import { cn } from "@/lib/utils";
import { ServerSettingsOverlay } from "@/features/user/ServerSettingsOverlay";

export type AuthMode = "login" | "register";

/**
 * 登录/注册共享布局（为横屏优化）：
 *
 * - 表单双列排布（grid-cols-2）：横屏高度有限而宽度充足，
 *   注册 4 个输入框按 2×2 排列，无需滚动即可一次完整呈现；
 *   所有输入框经由同一网格 → 宽度/高度/圆角/左右对齐天然一致
 * - 卡片外壳高度固定（占满内容区）：登录/注册切换时尺寸不变，无布局跳动
 * - 卡片内部三段式：切换按钮（shrink-0）/ 输入区（flex-1 滚动）/
 *   footer（shrink-0）——三者是稳定的 flex 兄弟，互不侵犯
 * - 键盘避让采用「滚动」而非「位移」（useImeScroll）：
 *   键盘弹出时仅滚动输入区内容让焦点框可见，切换按钮与提交按钮
 *   所在的布局区域从不改变，输入框永远不可能覆盖它们；
 *   键盘收起后布局天然复原
 */
export function AuthLayout({
  mode,
  onModeChange,
  children,
  footer,
}: {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  /** 输入区（双列网格，垂直居中，超出时滚动） */
  children: ReactNode;
  /** 卡片底部固定区（提交按钮 + 提示行） */
  footer: ReactNode;
}) {
  const backToHome = useSocialStore((s) => s.backToHome);
  const inputAreaRef = useImeScroll<HTMLDivElement>();
  const [serverOpen, setServerOpen] = useState(false);

  return (
    <div className="screen-enter relative flex h-full items-stretch gap-[5%] px-[5%] py-[4%]">
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-[3%] left-[3%]"
        onClick={backToHome}
        aria-label="返回"
      >
        <ChevronLeft className="size-5" />
      </Button>

      {/* 服务器设置入口（首次使用需先配置服务器地址） */}
      <Button
        variant="ghost"
        size="icon"
        className={cn("absolute top-[3%] right-[3%]", !getServerUrl() && "text-primary")}
        onClick={() => setServerOpen(true)}
        aria-label="服务器设置"
        title="服务器设置"
      >
        <Globe className="size-5" />
      </Button>
      {serverOpen ? <ServerSettingsOverlay onClose={() => setServerOpen(false)} /> : null}

      {/* 左侧品牌区 */}
      <div className="hidden w-[30%] max-w-sm flex-col items-center justify-center gap-5 sm:flex">
        <BrandMark className="h-[min(52%,180px)] w-auto max-w-full" />
        <div className="text-center">
          <p className="text-micro tracking-[0.42em] text-muted">四人联机对战</p>
          <p className="mt-2 max-w-[16rem] text-sm leading-relaxed text-muted">
            登录后即可创建房间、邀请好友，一起找出那个卧底。
          </p>
        </div>
      </div>

      {/* 右侧表单卡（高度固定，双列表单一次完整呈现） */}
      <div className="flex min-w-0 flex-1 items-center justify-center">
        <div className="flex h-full w-full max-w-xl flex-col rounded-3xl bg-surface p-5 shadow-[var(--shadow-card)]">
          {/* 登录/注册切换（固定，不随键盘移动） */}
          <div className="flex shrink-0 rounded-xl bg-surface-2 p-1">
            {(["login", "register"] as const).map((m) => (
              <Button
                key={m}
                size="sm"
                variant={mode === m ? "primary" : "ghost"}
                className="h-9 flex-1"
                onClick={() => onModeChange(m)}
              >
                {m === "login" ? "登录" : "注册"}
              </Button>
            ))}
          </div>

          {/* 输入区：双列网格，垂直居中；键盘弹出时仅此区域内部滚动避让，
              切换按钮与提交按钮的布局区域永不改变 */}
          <div
            ref={inputAreaRef}
            className="chat-scroll mt-4 flex min-h-0 flex-1 flex-col overflow-y-auto"
          >
            <div className="my-auto grid grid-cols-2 gap-3 py-1">{children}</div>
          </div>

          {/* 底部固定区：提交按钮 + 提示 */}
          <div className="mt-4 shrink-0">{footer}</div>
        </div>
      </div>
    </div>
  );
}

/** 卡片底部提交区（登录/注册共用样式：按钮 + 固定高度提示行，避免错误出现时跳动） */
export function AuthFooter({
  label,
  onSubmit,
  error,
  hint,
  disabled = false,
}: {
  label: string;
  onSubmit: () => void;
  error: string | null;
  hint: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Button size="lg" className={cn("w-full")} onClick={onSubmit} disabled={disabled}>
        {label}
      </Button>
      <p className="min-h-[1.75em] text-center text-micro leading-relaxed text-subtle">
        {error ? <span className="text-undercover">{error}</span> : hint}
      </p>
    </div>
  );
}
