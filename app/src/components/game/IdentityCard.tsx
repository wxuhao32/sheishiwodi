import { cn } from "@/lib/utils";

/**
 * 身份牌（词语牌）。
 *
 * 安全设计：牌面只展示「你的词语」，不出现「你是卧底 / 你是平民」
 * 之类的角色文字，也不用颜色区分角色 —— 卧底与平民的牌面完全一致，
 * 玩家只能通过词语差异自行推断身份。
 *
 * 身份揭示只发生在 gameover 复盘（GameOverScreen 公开全部身份）。
 */
export function IdentityCard({
  flipped,
  word,
  playerName,
}: {
  flipped: boolean;
  word: string | null;
  playerName: string;
}) {
  return (
    <div className={cn("card-flip h-full w-full", flipped && "is-flipped")}>
      <div className="card-flip-inner">
        {/* 牌背：未知状态 */}
        <div className="card-face overflow-hidden rounded-[1.75rem] bg-surface shadow-[var(--shadow-float)]">
          <div className="flex h-full flex-col items-center justify-between px-6 py-7">
            <p className="text-micro tracking-[0.35em] text-subtle">谁是卧底</p>
            <div className="flex size-[4.75rem] items-center justify-center rounded-full bg-primary-soft">
              <span className="font-display text-4xl leading-none text-primary">?</span>
            </div>
            <p className="text-xs text-muted">{playerName} 的身份牌</p>
          </div>
        </div>
        {/* 牌面：只展示词语，不展示角色 */}
        <div className="card-face card-face-back overflow-hidden rounded-[1.75rem] bg-surface shadow-[var(--shadow-float)]">
          <div className="h-1.5 w-full bg-primary" />
          <div className="flex h-[calc(100%-0.375rem)] flex-col items-center justify-between px-6 py-6 text-center">
            <p className="text-micro tracking-[0.35em] text-subtle">你的词语</p>
            <div>
              <p className="font-display text-3xl leading-none tracking-tight text-fg">
                {word ?? "—"}
              </p>
              <p className="mt-2 text-xs text-muted">
                结合他人的描述，留意词语是否不同
              </p>
            </div>
            <p className="text-micro text-subtle">描述时不要直接说出这个词</p>
          </div>
        </div>
      </div>
    </div>
  );
}
