import { create } from "zustand";
import { navigate } from "@/lib/navigation/store";
import { playSfx, unlockAudio } from "./audio";
import { MockGameSession } from "./mock-session";
import { OnlineGameSession } from "./online-session";
import {
  emptySnapshot,
  type ClientMessage,
  type GameMode,
  type GameSession,
  type Pace,
  type PublicSnapshot,
  type Screen,
} from "./types";

const SETTINGS_KEY = "undercover-settings-v1";

export interface Settings {
  sound: boolean;
  pace: Pace;
}

interface GameStore extends PublicSnapshot {
  overlay: "none" | "rules" | "settings";
  identityFlipped: boolean;
  selectedVoteId: string | null;
  speechDraft: string;
  settings: Settings;
  session: GameSession | null;
  bindSession: (session: GameSession) => void;
  /**
   * 开启对局：
   * - mode: "local"（默认）同一设备轮流查看身份；"online" 每人一台设备，
   *   服务器只向本机玩家下发身份
   * - autoStart: 跳过大厅等待，全员就位直接开局（联机房间模式复用）
   */
  openLobby: (opts?: { mode?: GameMode; autoStart?: boolean }) => void;
  /**
   * 进入联机对局：绑定 OnlineGameSession（服务器为唯一状态源）。
   * 由 social 层在收到 room:state(status=playing) 时调用，
   * 快照由 WS 下发，本地不创建任何对局状态。
   */
  openOnline: () => void;
  /** 联机对局结束回到房间（play_again 后服务器房间回到 waiting） */
  exitToRoom: () => void;
  goHome: () => void;
  send: (msg: ClientMessage) => void;
  setOverlay: (overlay: GameStore["overlay"]) => void;
  setIdentityFlipped: (v: boolean) => void;
  setSelectedVoteId: (id: string | null) => void;
  setSpeechDraft: (text: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  dispose: () => void;
}

function loadSettings(): Settings {
  if (typeof window === "undefined") return { sound: true, pace: "calm" };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { sound: true, pace: "calm" };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      sound: parsed.sound !== false,
      pace: parsed.pace === "fast" ? "fast" : "calm",
    };
  } catch {
    return { sound: true, pace: "calm" };
  }
}

function persistSettings(settings: Settings) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export const useGameStore = create<GameStore>((set, get) => ({
  ...emptySnapshot,
  overlay: "none",
  identityFlipped: false,
  selectedVoteId: null,
  speechDraft: "",
  settings: { sound: true, pace: "calm" },
  session: null,

  bindSession(session) {
    get().session?.disconnect();
    const unsub = session.subscribe((msg) => {
      if (msg.type === "sfx") {
        playSfx(msg.name, get().settings.sound);
        return;
      }
      const snap = msg.payload;
      const prevView = get().viewingPlayerId;
      const prevSpeaker = get().currentPlayerId;
      const prevVoter = get().currentVoterId;
      set({
        ...snap,
        identityFlipped:
          snap.viewingPlayerId !== prevView ? false : get().identityFlipped,
        // 投票者变化（本地模式换人）或离开投票阶段时清空选择
        selectedVoteId:
          snap.screen === "vote" && snap.currentVoterId === prevVoter
            ? get().selectedVoteId
            : null,
        // 发言者变化（本地模式换人）或离开描述阶段时清空草稿
        speechDraft:
          snap.screen === "play" && snap.currentPlayerId === prevSpeaker
            ? get().speechDraft
            : "",
      });
    });
    set({ session });
    void unsub;
  },

  openLobby(opts) {
    unlockAudio();
    playSfx("tap", get().settings.sound);
    const session = new MockGameSession({
      pace: get().settings.pace,
      mode: opts?.mode ?? "local",
      autoStart: opts?.autoStart ?? false,
    });
    get().bindSession(session);
    session.connect();
    set({
      overlay: "none",
      identityFlipped: false,
      selectedVoteId: null,
      speechDraft: "",
    });
    navigate.go("game");
  },

  openOnline() {
    unlockAudio();
    playSfx("tap", get().settings.sound);
    const session = new OnlineGameSession();
    get().bindSession(session);
    session.connect(); // 发送 game:sync，快照到达后进入身份阶段
    set({
      overlay: "none",
      identityFlipped: false,
      selectedVoteId: null,
      speechDraft: "",
    });
    navigate.go("game");
  },

  exitToRoom() {
    get().session?.disconnect();
    set({
      ...emptySnapshot,
      screen: "home" as Screen,
      session: null,
      overlay: "none",
      identityFlipped: false,
      selectedVoteId: null,
      speechDraft: "",
    });
    navigate.go("room");
  },

  goHome() {
    get().session?.disconnect();
    set({
      ...emptySnapshot,
      screen: "home" as Screen,
      session: null,
      overlay: "none",
      identityFlipped: false,
      selectedVoteId: null,
      speechDraft: "",
    });
    navigate.go("home");
  },

  send(msg) {
    if (msg.type !== "submit_speech") playSfx("tap", get().settings.sound);
    get().session?.send(msg);
  },

  setOverlay(overlay) {
    set({ overlay });
  },

  setIdentityFlipped(v) {
    set({ identityFlipped: v });
  },

  setSelectedVoteId(id) {
    set({ selectedVoteId: id });
  },

  setSpeechDraft(text) {
    set({ speechDraft: text });
  },

  updateSettings(patch) {
    const settings = { ...get().settings, ...patch };
    persistSettings(settings);
    get().session?.setPace(settings.pace);
    set({ settings });
  },

  dispose() {
    get().session?.disconnect();
    set({ session: null });
  },
}));

export function hydrateSettings() {
  useGameStore.setState({ settings: loadSettings() });
}
