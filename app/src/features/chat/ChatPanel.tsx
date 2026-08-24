import { ArrowDown, Mic, MicOff, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/game/Avatar";
import { Button } from "@/components/ui/button";
import { usePanelImeInset } from "@/lib/keyboard/ime";
import { useGameStore } from "@/lib/game/store";
import { useSocialStore } from "@/lib/social/store";
import { useVoiceStore } from "@/lib/voice/voiceStore";
import { cn } from "@/lib/utils";

/** 音量达到该等级（0~10）视为「正在说话」 */
const SPEAKING_LEVEL = 2;

/** 距底部多少像素内视为「跟随最新消息」 */
const BOTTOM_THRESHOLD = 48;

/**
 * 游戏内文字聊天面板（联机走服务器广播，演示为本地模拟）。
 *
 * IME 塌缩修复（根本原因：adjustNothing 下键盘悬浮，面板被顶起后可用
 * 高度骤减）：
 * - 键盘弹出时面板切换「紧凑模式」：更宽（46vw）、上下留白收紧、
 *   语音条/头部/输入区全部压缩，把高度让给消息流
 * - 抬升量封顶 60% 视口高：即使 IME 进入横屏 extract 全屏模式，
 *   面板也不会被挤成一条
 * - 展开状态只由用户点击 X（toggleChat(false)）收起；发送按钮
 *   onMouseDown preventDefault 避免误触失焦导致面板回落
 */
export function ChatPanel() {
  const chat = useSocialStore((s) => s.chat);
  const chatDraft = useSocialStore((s) => s.chatDraft);
  const setChatDraft = useSocialStore((s) => s.setChatDraft);
  const sendChat = useSocialStore((s) => s.sendChat);
  const toggleChat = useSocialStore((s) => s.toggleChat);
  const toggleMic = useSocialStore((s) => s.toggleMic);
  const micOn = useSocialStore((s) => s.micOn);
  const netOnline = useSocialStore((s) => s.netOnline);
  const room = useSocialStore((s) => s.room);

  const currentPlayerId = useGameStore((s) => s.currentPlayerId);
  const players = useGameStore((s) => s.players);
  const speaking = players.find((p) => p.id === currentPlayerId && !p.isHuman);

  // 联机语音实时状态（VAD 音量 / 远端麦克风）
  const levels = useVoiceStore((s) => s.levels);

  const scrollRef = useRef<HTMLDivElement>(null);
  /** 用户是否停留在消息底部（跟随新消息） */
  const atBottomRef = useRef(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const [showJump, setShowJump] = useState(false);

  // 键盘弹出且焦点在聊天输入框时，仅本面板避让，游戏主界面不受影响
  const [panelRef, imeInset] = usePanelImeInset<HTMLDivElement>();
  const imeOpen = imeInset > 0;
  // 抬升封顶：防止横屏 extract 全屏键盘把面板挤出屏幕
  const lift = imeOpen
    ? Math.min(imeInset, Math.round(window.innerHeight * 0.6))
    : 0;

  /**
   * 发送后失焦输入框：游戏内聊天发完即回游戏，
   * 同时解决部分输入法横屏收起时不上报 geometrychange、
   * 面板滞留紧凑模式的问题（失焦使 usePanelImeInset 归零）。
   */
  const sendAndBlur = () => {
    if (!chatDraft.trim()) return; // 空文本：保持焦点继续输入
    sendChat();
    inputRef.current?.blur();
    // 兜底：个别 WebView 失焦竞争，焦点仍滞留输入框 → 延时强制失焦
    window.setTimeout(() => {
      if (document.activeElement === inputRef.current) {
        inputRef.current?.blur();
      }
    }, 120);
  };

  /* --------------------- 智能滚动（跟随/回看两不误） --------------------- */

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD;
    atBottomRef.current = near;
    setShowJump(!near && el.scrollHeight > el.clientHeight);
  };

  const jumpToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    atBottomRef.current = true;
    setShowJump(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  // 挂载时定位到最新消息
  useEffect(() => {
    const el = scrollRef.current;
    el?.scrollTo({ top: el.scrollHeight });
  }, []);

  // 新消息到达：仅当用户停留在底部时才跟随
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !atBottomRef.current) return;
    el.scrollTo({ top: el.scrollHeight });
  }, [chat.length]);

  /* --------------------- 语音状态条文案 --------------------- */

  let voiceText: string;
  if (!micOn) {
    voiceText = "语音频道 · 未开启";
  } else if (netOnline && room) {
    // 真实 VAD：按音量等级判断谁在说话（自己 + 房间内其他玩家）
    const speakers = room.players
      .filter((p) => (p.isMe ? levels["me"] ?? 0 : levels[p.id] ?? 0) >= SPEAKING_LEVEL)
      .map((p) => (p.isMe ? "我" : p.name));
    voiceText = speakers.length
      ? `语音频道 · ${speakers.join("、")} 正在说话`
      : "语音频道 · 已开启";
  } else {
    voiceText = speaking ? `语音频道 · ${speaking.name} 正在说话` : "语音频道 · 已开启";
  }

  return (
    <div
      ref={panelRef}
      className={cn(
        "panel-in absolute right-3 z-30 flex flex-col overflow-hidden rounded-3xl bg-surface/95 shadow-[var(--shadow-float)] backdrop-blur-sm transition-[bottom] duration-200 ease-[var(--ease-out-soft)]",
        imeOpen
          ? "top-1.5 w-[clamp(320px,46vw,540px)]"
          : "top-3 w-[clamp(260px,26vw,320px)]",
      )}
      style={{ bottom: imeOpen ? `${lift}px` : "0.75rem" }}
    >
      {/* 面板头 */}
      <div
        className={cn(
          "flex shrink-0 items-center justify-between border-b border-border",
          imeOpen ? "px-3 py-2" : "px-4 py-3",
        )}
      >
        <h3 className="text-sm font-medium">文字聊天</h3>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          onClick={() => toggleChat(false)}
          aria-label="收起聊天"
        >
          <X className="size-4" />
        </Button>
      </div>

      {/* 语音频道状态条：迷你麦克风开关 + 实时说话状态 */}
      <div
        className={cn(
          "flex shrink-0 items-center gap-2.5",
          imeOpen ? "px-3 py-1.5" : "px-4 py-2",
          micOn ? "bg-primary-soft/70" : "bg-surface-2/70",
        )}
      >
        <button
          type="button"
          onClick={toggleMic}
          aria-label={micOn ? "关闭麦克风" : "开启麦克风"}
          aria-pressed={micOn}
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full transition-transform duration-150 ease-[var(--ease-press)] active:scale-[0.94]",
            micOn
              ? "bg-primary text-primary-fg"
              : "bg-surface text-muted hover:text-fg",
          )}
        >
          {micOn ? <Mic className="size-3.5" /> : <MicOff className="size-3.5" />}
        </button>
        {micOn ? (
          <span className="mic-bars shrink-0 text-primary">
            <span />
            <span />
            <span />
            <span />
          </span>
        ) : null}
        <p
          className={cn(
            "min-w-0 flex-1 truncate text-micro",
            micOn ? "text-primary" : "text-subtle",
          )}
        >
          {voiceText}
        </p>
      </div>

      {/* 消息流（独立滚动区；查看历史时不强制跳底） */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className={cn(
            "chat-scroll absolute inset-0 flex flex-col gap-2.5 overflow-y-auto",
            imeOpen ? "px-3 py-2" : "px-4 py-3",
          )}
        >
          {chat.length === 0 ? (
            <p className="mt-2 self-center text-center text-micro leading-relaxed text-subtle">
              暂无消息
              <br />
              发送文字与队友交流吧
            </p>
          ) : null}
          {chat.map((m) =>
            m.from ? (
              <div
                key={m.id}
                className={cn(
                  "flex items-end gap-2",
                  m.mine ? "flex-row-reverse" : "flex-row",
                )}
              >
                <Avatar id={m.from.avatar} size={24} className="mb-0.5" />
                <div
                  className={cn(
                    "max-w-[82%] rounded-2xl px-3 py-1.5 text-sm leading-snug break-words",
                    m.mine
                      ? "rounded-br-md bg-primary text-primary-fg"
                      : "rounded-bl-md bg-surface-2 text-fg",
                  )}
                >
                  {!m.mine ? (
                    <p className="text-micro text-subtle">{m.from.name}</p>
                  ) : null}
                  {m.text}
                </div>
              </div>
            ) : (
              <p
                key={m.id}
                className="self-center text-center text-micro leading-relaxed text-subtle"
              >
                {m.text}
              </p>
            ),
          )}
        </div>

        {/* 回到底部（查看历史时有新消息） */}
        {showJump ? (
          <button
            type="button"
            onClick={jumpToBottom}
            className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-surface-2 px-3 py-1.5 text-micro text-muted shadow-[var(--shadow-press)] transition-transform duration-150 ease-[var(--ease-press)] active:scale-[0.94]"
          >
            <ArrowDown className="size-3" />
            回到最新
          </button>
        ) : null}
      </div>

      {/* 输入区：Enter 即发送（不换行），与发送按钮走同一 sendChat */}
      <form
        className={cn(
          "flex shrink-0 items-center gap-2 border-t border-border",
          imeOpen ? "p-2" : "p-3",
        )}
        onSubmit={(e) => {
          e.preventDefault();
          sendAndBlur();
        }}
      >
        <input
          ref={inputRef}
          value={chatDraft}
          onChange={(e) => setChatDraft(e.target.value)}
          onKeyDown={(e) => {
            // 中文输入法组词确认的 Enter 不算发送（isComposing）
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault(); // Enter = 发送而非换行；也避免 form 双重提交
              sendAndBlur();
            }
          }}
          maxLength={60}
          enterKeyHint="send"
          placeholder="发消息给队友"
          className={cn(
            "min-w-0 flex-1 rounded-xl bg-surface-2 px-3 text-sm text-fg outline-none placeholder:text-subtle focus:ring-2 focus:ring-ring/30",
            imeOpen ? "h-9" : "h-10",
          )}
        />
        <Button
          type="submit"
          size="icon"
          className={cn("shrink-0", imeOpen ? "size-9" : "size-10")}
          disabled={!chatDraft.trim()}
          aria-label="发送"
          // 防止点击发送时输入框失焦 → 面板回落/键盘收起
          onMouseDown={(e) => e.preventDefault()}
        >
          <Send className="size-4" />
        </Button>
      </form>
    </div>
  );
}
