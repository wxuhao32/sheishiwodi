import { PlayerCard } from "@/components/game/PlayerCard";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/lib/game/store";

export function TallyScreen() {
  const players = useGameStore((s) => s.players);
  const voteCounts = useGameStore((s) => s.voteCounts);
  const eliminatedId = useGameStore((s) => s.eliminatedId);
  const send = useGameStore((s) => s.send);

  const eliminated = players.find((p) => p.id === eliminatedId);
  const maxVotes = Math.max(0, ...Object.values(voteCounts ?? {}));

  return (
    <div className="screen-enter flex h-full flex-col px-[4%] py-[3.5%]">
      <header className="flex items-end justify-between gap-4">
        <div>
          <p className="text-micro tracking-[0.28em] text-muted">投票结果</p>
          <h1 className="mt-1 font-display text-xl">
            {eliminated ? `${eliminated.name} 得票最高` : "本轮平票，无人出局"}
          </h1>
        </div>
        <Button onClick={() => send({ type: "continue" })}>
          {eliminated ? "查看淘汰" : "进入下一轮"}
        </Button>
      </header>

      <div className="mt-3 grid min-h-0 flex-1 grid-cols-4 gap-3">
        {players.map((player) => (
          <PlayerCard
            key={player.id}
            player={player}
            mode="tally"
            votes={voteCounts?.[player.id] ?? 0}
            selected={player.id === eliminatedId}
            maxVotes={maxVotes}
          />
        ))}
      </div>
    </div>
  );
}
