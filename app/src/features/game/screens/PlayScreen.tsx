import { PhaseTimer } from "@/components/game/PhaseTimer";
import { PlayerCard } from "@/components/game/PlayerCard";
import { Button } from "@/components/ui/button";
import { useKeyboardReveal } from "@/lib/keyboard/ime";
import { useGameStore } from "@/lib/game/store";
import { useSocialStore } from "@/lib/social/store";

/**
 * 发言阶段：
 * - 顶部中央 PhaseTimer 显示当前发言者的 60s 倒计时（服务器 phaseDeadline）
 * - 当前发言者卡片高亮 + 发言气泡；发言完成后其卡片下方出现「确认」按钮
 * - 全员确认后才进入投票；超时由会话端自动结束并代为确认（防卡死）
 */
export function PlayScreen() {
  const mode = useGameStore((s) => s.mode);
  const players = useGameStore((s) => s.players);
  const round = useGameStore((s) => s.round);
  const currentPlayerId = useGameStore((s) => s.currentPlayerId);
  const myPlayerId = useGameStore((s) => s.myPlayerId);
  const speeches = useGameStore((s) => s.speeches);
  const phaseDeadline = useGameStore((s) => s.phaseDeadline);
  const speechDraft = useGameStore((s) => s.speechDraft);
  const setSpeechDraft = useGameStore((s) => s.setSpeechDraft);
  const send = useGameStore((s) => s.send);
  const aliveCount = useGameStore((s) => s.aliveCount);
  const micOn = useSocialStore((s) => s.micOn);

  // 键盘弹出时仅上移底部发言行，牌桌与标题保持稳定
  const footerRef = useKeyboardReveal<HTMLElement>();

  const current = players.find((p) => p.id === currentPlayerId);
  // local：轮到的玩家就在本机操作，恒可输入；online：只有轮到自己才能输入
  const myTurn =
    mode === "local" ? Boolean(currentPlayerId) : currentPlayerId === myPlayerId;
  // 当前发言者已提交发言、等待其点击「确认」
  const awaitingConfirm = Boolean(current?.hasSpoken && !current?.hasConfirmed);
  // 允许替谁点「确认」：local = 当前发言者；online = 仅本机玩家自己
  const confirmActorId = mode === "local" ? currentPlayerId : myPlayerId;

  return (
    <div className="screen-enter relative flex h-full flex-col px-[4%] py-[3.5%]">
      {/* 发言倒计时：屏幕顶部中央（唯一时间源为服务器 phaseDeadline） */}
      <div className="absolute top-[3%] left-1/2 z-10 -translate-x-1/2">
        <PhaseTimer deadline={phaseDeadline} />
      </div>

      <header className="flex items-end justify-between gap-4">
        <div>
          <p className="text-micro tracking-[0.28em] text-muted">
            第 {round} 轮 · 描述阶段{mode === "local" ? " · 同一设备" : ""}
          </p>
          <h1 className="mt-1 font-display text-xl">
            {mode === "online" && myTurn
              ? "轮到你发言"
              : current
                ? `轮到 ${current.name} 发言`
                : "描述结束，准备投票"}
          </h1>
        </div>
        <p className="text-xs tabular-nums text-muted">在场 {aliveCount} 人</p>
      </header>

      <div className="mt-3 grid min-h-0 flex-1 grid-cols-4 gap-3">
        {players.map((player) => (
          <PlayerCard
            key={player.id}
            player={player}
            mode="play"
            current={player.id === currentPlayerId}
            speech={speeches[player.id]}
            voiceActive={micOn && player.id === currentPlayerId}
            onConfirm={
              player.id === confirmActorId
                ? () => send({ type: "confirm_speech" })
                : undefined
            }
          />
        ))}
      </div>

      <footer ref={footerRef} className="mt-3 flex shrink-0 items-center gap-3">
        {myTurn && current && !current.hasSpoken ? (
          <>
            <input
              value={speechDraft}
              onChange={(e) => setSpeechDraft(e.target.value)}
              maxLength={40}
              placeholder={
                mode === "local" && current
                  ? `请${current.name}用一句话描述你的词，不要直接说出来`
                  : "用一句话描述你的词，不要直接说出来"
              }
              className="h-11 min-w-0 flex-1 rounded-xl bg-surface px-4 text-sm text-fg shadow-[var(--shadow-press)] outline-none placeholder:text-subtle focus:ring-2 focus:ring-ring/30"
            />
            <Button
              disabled={!speechDraft.trim()}
              onClick={() => {
                send({ type: "submit_speech", text: speechDraft });
                setSpeechDraft("");
              }}
            >
              完成发言
            </Button>
          </>
        ) : myTurn && current && !current.hasConfirmed ? (
          <p className="flex h-11 flex-1 items-center rounded-xl bg-surface-2/80 px-4 text-sm text-muted">
            发言已提交。点击 {mode === "local" ? current.name : "你"}
            头像卡片下方的「确认」按钮结束本轮发言。
          </p>
        ) : (
          <p className="flex h-11 flex-1 items-center rounded-xl bg-surface-2/80 px-4 text-sm text-muted">
            {current
              ? awaitingConfirm
                ? `等待 ${current.name} 确认发言。`
                : "请注意听，找出描述最可疑的人。"
              : "全员描述完成，即将进入投票。"}
          </p>
        )}
      </footer>
    </div>
  );
}
