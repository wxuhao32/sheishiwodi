import { useSocialStore } from "@/lib/social/store";
import { useSpeechChatSync } from "./useSpeechChatSync";
import { ChatDock } from "./ChatDock";
import { ChatPanel } from "./ChatPanel";

/**
 * 游戏内交流组件组合：聊天面板展开时显示面板，收起时显示悬浮按钮列。
 * 同时把对局发言同步进聊天记录（永久保留，供玩家随时回看）。
 * （后续接入真实语音/IM 时只需替换内部实现）
 */
export function GameCommsDock() {
  const chatOpen = useSocialStore((s) => s.chatOpen);
  useSpeechChatSync();
  return chatOpen ? <ChatPanel /> : <ChatDock />;
}
