import { Check, Copy, Mic, MicOff, UserRoundPlus } from "lucide-react";
import { useState } from "react";
import { AppBar } from "@/components/game/AppBar";
import { Button } from "@/components/ui/button";
import { RoomEmptySlot, RoomPlayerCard } from "./RoomPlayerCard";
import { useSocialStore } from "@/lib/social/store";
import { cn } from "@/lib/utils";

/** 房间邀请进行中的好友（用于邀请状态条） */
const INVITE_HINT: Record<string, string> = {
  sending: "正在发送邀请",
  sent: "已发送邀请，等待接受",
};

export function RoomScreen() {
  const room = useSocialStore((s) => s.room);
  const friends = useSocialStore((s) => s.friends);
  const invites = useSocialStore((s) => s.invites);
  const leaveRoom = useSocialStore((s) => s.leaveRoom);
  const toggleReady = useSocialStore((s) => s.toggleReady);
  const startRoomGame = useSocialStore((s) => s.startRoomGame);
  const openFriends = useSocialStore((s) => s.openFriends);
  const netOnline = useSocialStore((s) => s.netOnline);
  const micOn = useSocialStore((s) => s.micOn);
  const toggleMic = useSocialStore((s) => s.toggleMic);

  const [copied, setCopied] = useState(false);

  if (!room) return null;

  const me = room.players.find((p) => p.isMe);
  const allReady = room.players.length === 4 && room.players.every((p) => p.isReady);
  const slots = [0, 1, 2, 3].map((i) => room.players[i] ?? null);

  const pendingInvites = friends.filter(
    (f) => invites[f.id] === "sending" || invites[f.id] === "sent",
  );

  const copyCode = async () => {
    try {
      await navigator.clipboard?.writeText(room.code);
    } catch {
      /* WebView 无剪贴板权限时忽略 */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="screen-enter flex h-full flex-col px-[4%] py-[3.5%]">
      <AppBar
        title="房间大厅"
        subtitle={
          allReady
            ? "全员已准备，可以开始游戏"
            : `当前人数 ${room.players.length}/4 · ${room.isHost ? "邀请好友加入" : "请准备"}`
        }
        onBack={leaveRoom}
        right={
          <>
            {netOnline ? (
              <Button
                variant="outline"
                onClick={toggleMic}
                aria-pressed={micOn}
                title={micOn ? "关闭麦克风" : "开启麦克风"}
              >
                {micOn ? <Mic className="size-4" /> : <MicOff className="size-4" />}
                {micOn ? "语音开" : "语音关"}
              </Button>
            ) : null}

            <button
              type="button"
              onClick={copyCode}
              className="flex h-10 items-center gap-2 rounded-xl bg-surface px-3.5 text-sm font-medium tabular-nums tracking-[0.2em] text-fg shadow-[var(--shadow-press)] transition-transform duration-150 ease-[var(--ease-press)] hover:bg-surface-2 active:scale-[0.96]"
              title="复制房间号"
            >
              {room.code}
              {copied ? (
                <Check className="size-4 text-civilian" />
              ) : (
                <Copy className="size-4 text-subtle" />
              )}
            </button>

            {room.isHost ? (
              <Button variant="outline" onClick={() => openFriends("invite")}>
                <UserRoundPlus className="size-4" />
                邀请好友
              </Button>
            ) : null}

            {me ? (
              <Button
                variant={me.isReady ? "secondary" : "tonal"}
                onClick={toggleReady}
              >
                {me.isReady ? "取消准备" : "准备"}
              </Button>
            ) : null}

            {room.isHost ? (
              <Button
                disabled={!allReady}
                className={cn(allReady && "pulse-ring")}
                onClick={startRoomGame}
              >
                开始游戏
              </Button>
            ) : null}
          </>
        }
      />

      {/* 邀请状态条 */}
      {pendingInvites.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {pendingInvites.map((f) => (
            <span
              key={f.id}
              className="flex items-center gap-2 rounded-full bg-primary-soft px-3 py-1 text-micro text-primary"
            >
              <span className="size-1.5 animate-pulse rounded-full bg-primary" />
              {f.name} · {INVITE_HINT[invites[f.id]]}
            </span>
          ))}
        </div>
      ) : null}

      {/* 玩家位 */}
      <div className="stagger-in mt-3 grid min-h-0 flex-1 grid-cols-4 gap-3">
        {slots.map((player, i) =>
          player ? (
            <RoomPlayerCard key={player.id} player={player} />
          ) : (
            <RoomEmptySlot
              key={`slot-${i}`}
              hint={room.isHost ? "点击邀请好友" : "等待加入"}
              onInvite={room.isHost ? () => openFriends("invite") : undefined}
            />
          ),
        )}
      </div>

      {/* 底部提示 */}
      {room.isHost ? (
        <p className="mt-3 text-xs text-muted">
          {allReady
            ? "全员已准备，点击「开始游戏」进入对局。"
            : "邀请好友加入，全员准备后即可开始游戏。"}
        </p>
      ) : (
        <p className="mt-3 text-xs text-muted">
          {allReady
            ? "全员已准备，等待房主开始游戏……"
            : "点击「准备」通知房主，全员准备后自动开始。"}
        </p>
      )}
    </div>
  );
}
