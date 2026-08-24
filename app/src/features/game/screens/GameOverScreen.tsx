import { Avatar } from "@/components/game/Avatar";
import { RoleBadge } from "@/components/game/RoleBadge";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/lib/game/store";
import { useSocialStore } from "@/lib/social/store";

export function GameOverScreen() {
  const players = useGameStore((s) => s.players);
  const identities = useGameStore((s) => s.identities);
  const winner = useGameStore((s) => s.winner);
  const civilianWord = useGameStore((s) => s.civilianWord);
  const undercoverWord = useGameStore((s) => s.undercoverWord);
  const send = useGameStore((s) => s.send);
  const exitGameToHome = useSocialStore((s) => s.exitGameToHome);

  const undercover = players.find(
    (p) => identities?.[p.id]?.role === "undercover",
  );
  const civiliansWin = winner === "civilian";

  return (
    <div className="screen-enter flex h-full items-stretch gap-8 px-[4.5%] py-[4.5%]">
      <div className="flex w-[42%] flex-col justify-center">
        <p className="text-micro tracking-[0.32em] text-muted">本局结束</p>
        <h1 className="mt-2 font-display text-3xl">
          {civiliansWin ? "平民获胜" : "卧底获胜"}
        </h1>
        <dl className="mt-5 space-y-2 text-sm">
          <div className="flex gap-3">
            <dt className="w-20 text-muted">卧底</dt>
            <dd>{undercover?.name ?? "—"}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-20 text-muted">卧底词</dt>
            <dd className="font-medium">{undercoverWord}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-20 text-muted">平民词</dt>
            <dd className="font-medium">{civilianWord}</dd>
          </div>
        </dl>
        <div className="mt-7 flex gap-3">
          <Button size="lg" onClick={() => send({ type: "play_again" })}>
            再来一局
          </Button>
          <Button size="lg" variant="secondary" onClick={exitGameToHome}>
            返回首页
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-2 gap-3">
        {players.map((player) => {
          const ident = identities?.[player.id];
          return (
            <div
              key={player.id}
              className="flex items-center gap-3 rounded-3xl bg-surface px-4 py-3 shadow-[var(--shadow-card)]"
            >
              <Avatar id={player.avatar} size={48} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {player.name}
                  {player.isHuman ? " · 你" : ""}
                </p>
                <div className="mt-1 flex items-center gap-2">
                  {ident ? <RoleBadge role={ident.role} size="sm" /> : null}
                  <span className="text-xs text-muted">{ident?.word}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
