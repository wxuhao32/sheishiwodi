import { Eye, EyeOff } from "lucide-react";
import { type InputHTMLAttributes, type ReactNode, forwardRef } from "react";
import { cn } from "@/lib/utils";

/**
 * 通用输入框：所有实例宽度/高度/圆角/边距完全一致（w-full），
 * 图标内置于输入框内部，不占用额外外部宽度，保证视觉对齐。
 */
export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  /** 内置左侧图标 */
  icon?: ReactNode;
  /** 内置右侧区域（如密码可见切换） */
  trailing?: ReactNode;
  /** 校验失败态（红色描边） */
  invalid?: boolean;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(
  ({ icon, trailing, invalid, className, ...props }, ref) => (
    <div className="relative w-full">
      {icon ? (
        <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-subtle">
          {icon}
        </span>
      ) : null}
      <input
        ref={ref}
        className={cn(
          "h-11 w-full rounded-xl bg-surface-2 px-4 text-sm text-fg shadow-[var(--shadow-press)] outline-none placeholder:text-subtle focus:ring-2 focus:ring-ring/30",
          icon && "pl-10",
          trailing && "pr-11",
          invalid && "ring-2 ring-undercover/40",
          className,
        )}
        {...props}
      />
      {trailing ? (
        <span className="absolute top-1/2 right-1.5 -translate-y-1/2">{trailing}</span>
      ) : null}
    </div>
  ),
);
TextField.displayName = "TextField";

/** 密码输入框：内置可见性切换 */
export function PasswordField({
  visible,
  onToggleVisible,
  ...props
}: TextFieldProps & {
  visible: boolean;
  onToggleVisible: () => void;
}) {
  return (
    <TextField
      {...props}
      type={visible ? "text" : "password"}
      trailing={
        <button
          type="button"
          onClick={onToggleVisible}
          aria-label={visible ? "隐藏密码" : "显示密码"}
          className="flex size-8 items-center justify-center rounded-lg text-subtle transition-colors hover:bg-surface hover:text-fg"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      }
    />
  );
}
