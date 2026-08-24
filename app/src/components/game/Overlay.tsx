import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

/**
 * 通用弹层卡片（模态）：
 *
 * 明确的父子层级与尺寸约束 —— 外壳为纵向 flex 列，高度封顶
 * （max-h），内部三段式结构：
 *
 *   ┌─────────────────────┐
 *   │ 标题行   (shrink-0) │  ← 永不滚动、永不被内容遮挡
 *   ├─────────────────────┤
 *   │ 内容区   (flex-1)   │  ← 独立滚动（min-h-0 + overflow-y-auto）
 *   │  ...可滚动内容...    │
 *   └─────────────────────┘
 *
 * 内容再多也只会让内容区滚动，标题与外壳结构保持稳定。
 */
export function Overlay({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="overlay-in absolute inset-0 z-40 flex items-center justify-center bg-fg/20 px-8"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal
        aria-labelledby="overlay-title"
        className="panel-in relative flex max-h-[86%] w-[min(560px,88%)] flex-col overflow-hidden rounded-3xl bg-surface shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题区：固定，不参与滚动 */}
        <div className="flex shrink-0 items-center justify-between gap-4 px-6 pt-5 pb-4">
          <h2 id="overlay-title" className="font-display text-xl">
            {title}
          </h2>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭">
            <X className="size-5" />
          </Button>
        </div>

        {/* 内容区：独立滚动，绝不影响标题 */}
        <div className="chat-scroll min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          {children}
        </div>
      </div>
    </div>
  );
}
