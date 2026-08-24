import { useEffect, useRef, useState } from "react";

/**
 * 本地倒计时 Hook（用于固定秒数的阶段，如身份查看 10 秒）。
 *
 * - active 为 false 时归位到初始秒数（不计时）
 * - active 变 true 的那一刻从 `seconds` 开始倒数
 * - 归零时触发 onEnd（只会触发一次）
 * - 返回剩余整秒数，供 UI 渲染 10/9/8…1
 *
 * 限时对局的阶段倒计时（发言/投票 60s）不用本 Hook：
 * 那类以服务器下发的 phaseDeadline 为准（见 PhaseTimer 组件），
 * 保证多端一致且超时兜底由会话端执行。
 */
export function useCountdown(
  active: boolean,
  seconds: number,
  onEnd: () => void,
): number {
  const [remain, setRemain] = useState(seconds);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    if (!active) {
      setRemain(seconds);
      return;
    }
    const start = Date.now();
    setRemain(seconds);
    const timer = window.setInterval(() => {
      const left = seconds - (Date.now() - start) / 1000;
      if (left <= 0) {
        window.clearInterval(timer);
        setRemain(0);
        onEndRef.current();
        return;
      }
      setRemain(Math.ceil(left));
    }, 200);
    return () => window.clearInterval(timer);
  }, [active, seconds]);

  return remain;
}
