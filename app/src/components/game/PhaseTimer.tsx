import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * 阶段倒计时胶囊（屏幕顶部中央）：
 *
 * 以服务器下发的 phaseDeadline（epoch ms）为唯一时间源，
 * 格式 01:00 → 00:59 → … → 00:00，最后 10 秒转为警示色。
 * deadline 为 null 时不渲染（该阶段无时限）。
 *
 * 超时后的流转（自动结束发言 / 弃权）由会话端执行，
 * 本组件只负责显示，不驱动状态机。
 */
export function PhaseTimer({ deadline }: { deadline: number | null }) {
  const remain = useRemaining(deadline);
  if (deadline == null || remain == null) return null;

  const total = Math.ceil(remain / 1000);
  const mm = String(Math.floor(total / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  const urgent = remain <= 10_000;

  return (
    <div
      role="timer"
      aria-label={`剩余 ${mm} 分 ${ss} 秒`}
      className={cn(
        "flex h-9 items-center gap-2 rounded-full px-4 shadow-[var(--shadow-press)] tabular-nums transition-colors duration-300",
        urgent ? "bg-undercover/10 text-undercover" : "bg-surface text-fg",
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          urgent ? "animate-pulse bg-undercover" : "bg-primary",
        )}
      />
      <span className="text-sm font-medium tracking-wider">
        {mm}:{ss}
      </span>
    </div>
  );
}

/** 每秒（最后 10 秒每 200ms）刷新一次的剩余毫秒数 */
function useRemaining(deadline: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());

  useTick(deadline, () => setNow(Date.now()));
  if (deadline == null) return null;
  return Math.max(0, deadline - now);
}

function useTick(deadline: number | null, onTick: () => void) {
  const ref = useRef(onTick);
  ref.current = onTick;
  useEffect(() => {
    if (deadline == null) return;
    const timer = window.setInterval(
      () => ref.current(),
      deadline - Date.now() <= 10_000 ? 200 : 1000,
    );
    return () => window.clearInterval(timer);
  }, [deadline]);
}
