/**
 * 玩家头像下方的发言气泡：
 *
 * - 气泡带向上的小尾巴，明确指向该玩家的头像 —— 一眼可知是谁说的
 * - 文字过长自动换行（line-clamp-3 限高），不会撑破卡片、
 *   也不会遮挡相邻玩家卡片 / 倒计时等核心 UI
 */
export function SpeechBubble({ text }: { text: string }) {
  return (
    <div className="mt-2 w-full">
      <div className="relative rounded-xl bg-primary-soft px-2.5 py-1.5">
        <span
          aria-hidden
          className="absolute -top-1 left-1/2 size-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-primary-soft"
        />
        <p className="line-clamp-3 text-left text-micro leading-snug text-fg">
          {text}
        </p>
      </div>
    </div>
  );
}
