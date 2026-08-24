import { useEffect, useState } from "react";
import { Avatar } from "@/components/game/Avatar";
import { CountdownRing } from "@/components/game/CountdownRing";
import { IdentityCard } from "@/components/game/IdentityCard";
import { Button } from "@/components/ui/button";
import { useCountdown } from "@/lib/timer/use-countdown";
import { useGameStore } from "@/lib/game/store";

/** 身份牌亮出后的固定展示时长（秒）：期间不可跳过，防止一闪而过 */
const IDENTITY_SECONDS = 10;

/**
 * 身份查看阶段：按对局模式走两套完全不同的流程。
 *
 * local（同一设备）：
 *   交接屏「请玩家 X 查看身份 / 请将设备交给玩家 X」
 *   → 翻牌查看 → 10 秒倒计时（期间无任何按钮，防误触/防一闪而过）
 *   → 自动隐藏并流转到下一位 → 4 人全部完成后进入游戏
 *
 * online（每人一台设备）：
 *   无交接。直接查看自己的身份牌（服务器只下发本机玩家的身份），
 *   同样 10 秒倒计时后自动确认；其余玩家仅显示「已查看」公开状态。
 */
export function IdentityScreen() {
  const mode = useGameStore((s) => s.mode);
  const players = useGameStore((s) => s.players);
  const myPlayerId = useGameStore((s) => s.myPlayerId);
  const viewingPlayerId = useGameStore((s) => s.viewingPlayerId);
  const revealedIdentity = useGameStore((s) => s.revealedIdentity);
  const identityFlipped = useGameStore((s) => s.identityFlipped);
  const setIdentityFlipped = useGameStore((s) => s.setIdentityFlipped);
  const send = useGameStore((s) => s.send);

  if (mode === "online") {
    return (
      <OnlineIdentityView
        players={players}
        myPlayerId={myPlayerId}
        revealedIdentity={revealedIdentity}
        identityFlipped={identityFlipped}
        setIdentityFlipped={setIdentityFlipped}
        send={send}
      />
    );
  }

  return (
    <LocalIdentityView
      players={players}
      viewingPlayerId={viewingPlayerId}
      revealedIdentity={revealedIdentity}
      identityFlipped={identityFlipped}
      setIdentityFlipped={setIdentityFlipped}
      send={send}
    />
  );
}

type Send = (msg: Parameters<ReturnType<typeof useGameStore.getState>["send"]>[0]) => void;

/**
 * 共用倒计时逻辑：牌亮出即开始倒数，归零后自动隐藏并确认查看完成。
 * resetKey（本地模式 = 当前查看者）变化时复位确认态。
 * 返回剩余秒数 + 是否已进入「已确认、等待流转」状态。
 */
function useIdentityCountdown(
  flipped: boolean,
  resetKey: string | null,
  setIdentityFlipped: (v: boolean) => void,
  send: Send,
) {
  // 倒计时结束后置位：期间按钮全部隐藏，防止倒计时内误触提前进入游戏
  const [done, setDone] = useState(false);

  useEffect(() => {
    setDone(false);
  }, [resetKey]);

  const remain = useCountdown(flipped && !done, IDENTITY_SECONDS, () => {
    setDone(true);
    setIdentityFlipped(false);
    send({ type: "identity_done" });
  });
  return { remain, done };
}

/* ----------------------------- 本地模式 ----------------------------- */

function LocalIdentityView({
  players,
  viewingPlayerId,
  revealedIdentity,
  identityFlipped,
  setIdentityFlipped,
  send,
}: {
  players: ReturnType<typeof useGameStore.getState>["players"];
  viewingPlayerId: string | null;
  revealedIdentity: ReturnType<typeof useGameStore.getState>["revealedIdentity"];
  identityFlipped: boolean;
  setIdentityFlipped: (v: boolean) => void;
  send: Send;
}) {
  const viewer = players.find((p) => p.id === viewingPlayerId);
  const index = players.findIndex((p) => p.id === viewingPlayerId);
  const isLast = index === players.length - 1;
  const flipped = identityFlipped && Boolean(revealedIdentity);
  const [handoff, setHandoff] = useState(true);
  const { remain, done } = useIdentityCountdown(
    flipped,
    viewingPlayerId,
    setIdentityFlipped,
    send,
  );

  // 换人时强制回到交接屏（翻牌状态由 game store 在 viewingPlayerId 变化时复位）
  useEffect(() => {
    setHandoff(true);
  }, [viewingPlayerId]);

  const onReveal = () => {
    if (!revealedIdentity) send({ type: "reveal_identity" });
    setIdentityFlipped(true);
  };

  if (handoff && viewer) {
    const first = index === 0;
    return (
      <div className="screen-enter flex h-full items-center justify-center px-[6%]">
        <div className="stagger-in flex max-w-lg flex-col items-center text-center">
          <Avatar id={viewer.avatar} size={88} />
          <p className="mt-5 text-micro tracking-[0.32em] text-muted">
            身份查看 · {index + 1}/{players.length}
          </p>
          <h1 className="mt-2 font-display text-3xl leading-tight">
            {first ? `请${viewer.name}查看身份` : `请将设备交给${viewer.name}`}
          </h1>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted">
            {first
              ? "请确认周围没有其他玩家正在看屏幕，再查看身份。"
              : `${viewer.name} 拿到设备后，独自查看并记住自己的词语。`}
          </p>
          <Button size="lg" className="mt-7 min-w-[10.5rem]" onClick={() => setHandoff(false)}>
            开始查看
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen-enter flex h-full items-center gap-8 px-[5%] py-[5%]">
      <div className="flex w-[46%] flex-col items-start">
        <div className="flex items-center gap-2">
          {players.map((p, i) => (
            <span
              key={p.id}
              className={
                i === index
                  ? "h-1.5 w-6 rounded-full bg-primary"
                  : i < index
                    ? "h-1.5 w-3 rounded-full bg-primary/40"
                    : "h-1.5 w-3 rounded-full bg-border"
              }
            />
          ))}
        </div>
        <h1 className="mt-4 font-display text-3xl leading-tight">
          {viewer?.name ?? "玩家"}，请查看你的词语
        </h1>
        <p className="mt-3 max-w-[22rem] text-sm leading-relaxed text-muted">
          词语只对你可见。翻牌后有 {IDENTITY_SECONDS} 秒记忆时间，到点自动隐藏。
        </p>

        <div className="mt-7 flex min-h-[4rem] flex-wrap items-center gap-4">
          {flipped && !done ? (
            <>
              <CountdownRing remain={remain} total={IDENTITY_SECONDS} />
              <p className="max-w-[16rem] text-sm leading-relaxed text-muted">
                正在记忆词语，{remain} 秒后自动隐藏
                {isLast ? "并开始游戏" : "并交给下一位"}。
              </p>
            </>
          ) : done ? (
            <p className="text-sm text-muted">
              {isLast ? "已记录，正在开始游戏…" : "查看完成，请将设备交给下一位…"}
            </p>
          ) : (
            <Button size="lg" onClick={onReveal}>
              查看身份
            </Button>
          )}
        </div>
      </div>
      <div className="flex h-full w-[42%] items-center justify-center">
        <div className="aspect-[3/4] h-[min(100%,320px)] max-h-full w-auto max-w-full">
          <IdentityCard
            flipped={flipped}
            word={revealedIdentity?.word ?? null}
            playerName={viewer?.name ?? "玩家"}
          />
        </div>
      </div>
    </div>
  );
}

/* ----------------------------- 联机模式 ----------------------------- */

function OnlineIdentityView({
  players,
  myPlayerId,
  revealedIdentity,
  identityFlipped,
  setIdentityFlipped,
  send,
}: {
  players: ReturnType<typeof useGameStore.getState>["players"];
  myPlayerId: string;
  revealedIdentity: ReturnType<typeof useGameStore.getState>["revealedIdentity"];
  identityFlipped: boolean;
  setIdentityFlipped: (v: boolean) => void;
  send: Send;
}) {
  const me = players.find((p) => p.id === myPlayerId);
  const flipped = identityFlipped && Boolean(revealedIdentity);
  const seenCount = players.filter((p) => p.hasSeenIdentity).length;
  const others = players.filter((p) => p.id !== myPlayerId);
  const { remain, done } = useIdentityCountdown(
    flipped,
    null,
    setIdentityFlipped,
    send,
  );

  const onReveal = () => {
    if (!revealedIdentity) send({ type: "reveal_identity" });
    setIdentityFlipped(true);
  };

  return (
    <div className="screen-enter flex h-full items-center gap-8 px-[5%] py-[5%]">
      <div className="flex w-[46%] flex-col items-start">
        <p className="text-micro tracking-[0.32em] text-muted">你的身份牌</p>
        <h1 className="mt-2 font-display text-3xl leading-tight">
          查看你的词语
        </h1>
        <p className="mt-3 max-w-[22rem] text-sm leading-relaxed text-muted">
          词语只下发给你本人。翻牌后有 {IDENTITY_SECONDS} 秒记忆时间，到点自动确认。
        </p>

        {/* 其他玩家：仅公开状态（已查看/待查看），不含身份 */}
        <div className="mt-5 flex items-center gap-4">
          {others.map((p) => (
            <span
              key={p.id}
              className="flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-micro text-muted shadow-[var(--shadow-press)]"
            >
              <span
                className={
                  p.hasSeenIdentity
                    ? "size-1.5 rounded-full bg-civilian"
                    : "size-1.5 rounded-full bg-border"
                }
              />
              {p.hasSeenIdentity ? "已查看" : "待查看"}
            </span>
          ))}
          <span className="text-micro text-subtle tabular-nums">
            {seenCount}/{players.length}
          </span>
        </div>

        <div className="mt-7 flex min-h-[4rem] flex-wrap items-center gap-4">
          {flipped && !done ? (
            <>
              <CountdownRing remain={remain} total={IDENTITY_SECONDS} />
              <p className="max-w-[16rem] text-sm leading-relaxed text-muted">
                正在记忆词语，{remain} 秒后自动确认并进入游戏。
              </p>
            </>
          ) : done ? (
            <p className="text-sm text-muted">
              已确认。等待其他玩家查看身份…（{seenCount}/{players.length}）
            </p>
          ) : (
            <Button size="lg" onClick={onReveal}>
              查看身份
            </Button>
          )}
        </div>
      </div>
      <div className="flex h-full w-[42%] items-center justify-center">
        <div className="aspect-[3/4] h-[min(100%,320px)] max-h-full w-auto max-w-full">
          <IdentityCard
            flipped={flipped}
            word={revealedIdentity?.word ?? null}
            playerName={me?.name ?? "你"}
          />
        </div>
      </div>
    </div>
  );
}
