import { AppBar } from "@/components/game/AppBar";
import { PlayerCard } from "@/components/game/PlayerCard";
import { Button } from "@/components/ui/button";
import { HUMAN_ID } from "@/lib/game/types";
import { useGameStore } from "@/lib/game/store";

export function LobbyScreen() {
  const mode = useGameStore((s) => s.mode);
  const players = useGameStore((s) => s.players);
  const joinedCount = useGameStore((s) => s.joinedCount);
  const send = useGameStore((s) => s.send);
  const goHome = useGameStore((s) => s.goHome);

  const me = players.find((p) => p.id === HUMAN_ID);
  const allJoined = players.length === 4 && players.every((p) => p.joined);
  const allReady = allJoined && players.every((p) => p.isReady);
  const slots = [0, 1, 2, 3].map((i) => players[i] ?? null);
  const isLocal = mode === "local";

  return (
    <div className="screen-enter flex h-full flex-col px-[4%] py-[4%]">
      <AppBar
        title="游戏准备"
        subtitle={
          isLocal
            ? "本地游玩 · 同一设备 · 4 位玩家已就座"
            : allJoined
              ? `当前人数 ${joinedCount}/4 · 请确认准备`
              : `当前人数 ${joinedCount}/4 · 正在等待玩家加入`
        }
        onBack={goHome}
        right={
          <>
            {!isLocal && !me?.isReady && me?.joined ? (
              <Button variant="tonal" onClick={() => send({ type: "player_ready" })}>
                准备
              </Button>
            ) : null}
            <Button disabled={!allReady} onClick={() => send({ type: "start_game" })}>
              {isLocal ? "开始查看身份" : "开始游戏"}
            </Button>
          </>
        }
      />

      <div className="stagger-in mt-4 grid min-h-0 flex-1 grid-cols-4 gap-3">
        {slots.map((player, i) => (
          <PlayerCard key={player?.id ?? `slot-${i}`} player={player} mode="lobby" />
        ))}
      </div>
    </div>
  );
}
