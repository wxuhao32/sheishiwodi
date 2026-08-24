import { PhaseTimer } from "@/components/game/PhaseTimer";
import { PlayerCard } from "@/components/game/PlayerCard";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/lib/game/store";

/**
 * 投票阶段：
 * - 顶部中央 PhaseTimer 显示全员投票的 60s 倒计时（服务器 phaseDeadline）
 * - 倒计时结束，未投票玩家由会话端自动按「弃权」处理并立即统计
 * - local：同一设备，按 currentVoterId 轮流投票；online：各设备独立投票
 * 两种模式都只能看到玩家昵称/头像/状态，看不到任何身份信息。
 */
export function VoteScreen() {
  const mode = useGameStore((s) => s.mode);
  const players = useGameStore((s) => s.players);
  const round = useGameStore((s) => s.round);
  const phaseDeadline = useGameStore((s) => s.phaseDeadline);
  const currentVoterId = useGameStore((s) => s.currentVoterId);
  const myPlayerId = useGameStore((s) => s.myPlayerId);
  const selectedVoteId = useGameStore((s) => s.selectedVoteId);
  const setSelectedVoteId = useGameStore((s) => s.setSelectedVoteId);
  const send = useGameStore((s) => s.send);

  const me = players.find((p) => p.id === myPlayerId);
  // local：轮到本机操作的投票者；online：本机玩家自己
  const voter =
    mode === "local"
      ? players.find((p) => p.id === currentVoterId)
      : me;
  const alreadyVoted = Boolean(voter?.hasVoted);
  const canVote = Boolean(voter?.isAlive) && !alreadyVoted;
  const votedCount = players.filter((p) => p.isAlive && p.hasVoted).length;
  const aliveCount = players.filter((p) => p.isAlive).length;

  return (
    <div className="screen-enter relative flex h-full flex-col px-[4%] py-[3.5%]">
      {/* 投票倒计时：屏幕顶部中央；归零后未投票者自动弃权 */}
      <div className="absolute top-[3%] left-1/2 z-10 -translate-x-1/2">
        <PhaseTimer deadline={phaseDeadline} />
      </div>

      <header className="flex items-end justify-between gap-4">
        <div>
          <p className="text-micro tracking-[0.28em] text-muted">
            第 {round} 轮 · 投票阶段{mode === "local" ? " · 同一设备" : ""}
          </p>
          <h1 className="mt-1 font-display text-xl">
            {voter?.isAlive
              ? mode === "local"
                ? `请${voter.name}投票`
                : "选择你要淘汰的人"
              : "你已出局，等待其余玩家投票"}
          </h1>
        </div>
        <p className="text-xs tabular-nums text-muted">
          已投票 {votedCount}/{aliveCount}
        </p>
      </header>

      <div className="mt-3 grid min-h-0 flex-1 grid-cols-4 gap-3">
        {players.map((player) => (
          <PlayerCard
            key={player.id}
            player={player}
            mode="vote"
            selected={selectedVoteId === player.id}
            current={mode === "local" && player.id === voter?.id}
            disabled={!canVote || !player.isAlive || player.id === voter?.id}
            onClick={
              !canVote || player.id === voter?.id || !player.isAlive
                ? undefined
                : () => setSelectedVoteId(player.id)
            }
          />
        ))}
      </div>

      <footer className="mt-3 flex items-center justify-between">
        <p className="text-sm text-muted">
          {!voter?.isAlive
            ? "观战中。"
            : alreadyVoted
              ? mode === "local"
                ? "已提交，请交给下一位玩家。"
                : "已提交，等待其余玩家。"
              : "不能投自己。选中后确认投票；倒计时结束未投票视为弃权。"}
        </p>
        {voter?.isAlive ? (
          <Button
            disabled={!selectedVoteId || alreadyVoted}
            onClick={() => {
              if (!selectedVoteId) return;
              send({ type: "cast_vote", targetId: selectedVoteId });
            }}
          >
            确认投票
          </Button>
        ) : null}
      </footer>
    </div>
  );
}
