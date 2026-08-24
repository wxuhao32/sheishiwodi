import { cn } from "@/lib/utils";

/**
 * 身份查看倒计时环（大号）：
 *
 * 身份牌亮出后显示 10 → 1 的倒数，环形进度随时间消耗。
 * 视觉明显但安静（主色描边、不做闪烁），不干扰阅读词语。
 */
export function CountdownRing({
  remain,
  total,
}: {
  /** 剩余秒数 */
  remain: number;
  /** 总秒数 */
  total: number;
}) {
  const progress = Math.max(0, Math.min(1, remain / total));
  const size = 64;
  const stroke = 5;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;

  return (
    <div
      role="timer"
      aria-label={`身份查看剩余 ${remain} 秒`}
      className="relative flex items-center justify-center"
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-surface-2"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
          className={cn(
            "transition-[stroke-dashoffset] duration-300 ease-linear",
            remain <= 3 ? "stroke-undercover" : "stroke-primary",
          )}
        />
      </svg>
      <span
        className={cn(
          "absolute font-display text-xl leading-none tabular-nums",
          remain <= 3 ? "text-undercover" : "text-fg",
        )}
      >
        {remain}
      </span>
    </div>
  );
}
