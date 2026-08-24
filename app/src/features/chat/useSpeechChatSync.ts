import { useEffect, useRef } from "react";
import { useGameStore } from "@/lib/game/store";
import { useSocialStore } from "@/lib/social/store";

/**
 * 对局发言 → 聊天记录同步（演示模式专用）：
 *
 * 监听游戏状态里的 speeches（每轮每位玩家一条），把新出现的发言
 * 永久写入对局聊天记录（pushGameChat），后续玩家可随时回看。
 *
 * - 以「轮次 + 玩家」为 key 去重；进入新一轮或回到大厅时复位
 * - 真实联机（netOnline）时本 Hook 不做任何事：发言由服务器
 *   广播 chat:message 统一写入，避免双份消息
 * - 本地模式面对面交流（无聊天 UI，不挂载本 Hook）
 */
export function useSpeechChatSync() {
  const speeches = useGameStore((s) => s.speeches);
  const players = useGameStore((s) => s.players);
  const round = useGameStore((s) => s.round);
  const screen = useGameStore((s) => s.screen);
  const netOnline = useSocialStore((s) => s.netOnline);

  const pushed = useRef(new Set<string>());
  const prevRound = useRef(round);

  // 新一轮 / 新对局：清空去重记录
  useEffect(() => {
    if (round !== prevRound.current) {
      pushed.current.clear();
      prevRound.current = round;
    }
    if (screen === "lobby" || screen === "home") {
      pushed.current.clear();
    }
  }, [round, screen]);

  useEffect(() => {
    if (netOnline) return; // 真实联机：由服务器广播 chat:message 写入
    const { pushGameChat } = useSocialStore.getState();
    for (const p of players) {
      const text = speeches[p.id];
      if (!text) continue;
      const key = `${round}:${p.id}`;
      // 先记 key 再写入，避免 StrictMode 双执行导致消息重复
      if (pushed.current.has(key)) continue;
      pushed.current.add(key);
      pushGameChat({ name: p.name, avatar: p.avatar }, text, p.isHuman);
    }
  }, [speeches, players, round, netOnline]);
}
