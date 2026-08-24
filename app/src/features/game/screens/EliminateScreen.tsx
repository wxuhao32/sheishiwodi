import { Avatar } from "@/components/game/Avatar";
import { RoleBadge } from "@/components/game/RoleBadge";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/lib/game/store";

export function EliminateScreen() {
  const players = useGameStore((s) => s.players);
  const eliminatedId = useGameStore((s) => s.eliminatedId);
  const eliminatedRole = useGameStore((s) => s.eliminatedRole);
  const send = useGameStore((s) => s.send);

  const player = players.find((p) => p.id === eliminatedId);
  const isUndercover = eliminatedRole === "undercover";

  return (
    <div className="screen-enter flex h-full items-center justify-center gap-12 px-[6%]">
      <div className="relative">
        {player ? <Avatar id={player.avatar} size={128} className="grayscale" /> : null}
        <div className="stamp-in absolute -right-6 -bottom-2 rounded-md border-2 border-undercover px-2.5 py-1 font-display text-lg tracking-widest text-undercover">
          出局
        </div>
      </div>
      <div className="max-w-md">
        <p className="text-micro tracking-[0.32em] text-muted">淘汰公示</p>
        <h1 className="mt-2 font-display text-3xl">{player?.name ?? "玩家"} 被淘汰</h1>
        <div className="mt-3 flex items-center gap-2 text-lg">
          <span>身份是</span>
          {eliminatedRole ? <RoleBadge role={eliminatedRole} /> : null}
        </div>
        <p className="mt-2 text-sm text-muted">
          {isUndercover
            ? "卧底已经暴露，平民阵营即将获胜。"
            : "平民被误伤。若场上只剩两人且卧底仍在，卧底将获胜。"}
        </p>
        <Button className="mt-6" size="lg" onClick={() => send({ type: "continue" })}>
          继续
        </Button>
      </div>
    </div>
  );
}
