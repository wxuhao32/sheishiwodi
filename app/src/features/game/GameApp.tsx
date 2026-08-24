import { useEffect } from "react";
import { HomeScreen } from "@/features/home/HomeScreen";
import { LobbyScreen } from "./screens/LobbyScreen";
import { IdentityScreen } from "./screens/IdentityScreen";
import { PlayScreen } from "./screens/PlayScreen";
import { VoteScreen } from "./screens/VoteScreen";
import { TallyScreen } from "./screens/TallyScreen";
import { EliminateScreen } from "./screens/EliminateScreen";
import { GameOverScreen } from "./screens/GameOverScreen";
import { RulesOverlay, SettingsOverlay } from "./screens/Overlays";
import { GameCommsDock } from "@/features/chat/GameCommsDock";
import { AuthScreen } from "@/features/auth/AuthScreen";
import { ProfileScreen } from "@/features/user/ProfileScreen";
import { MultiplayerHomeScreen } from "@/features/room/MultiplayerHomeScreen";
import { RoomScreen } from "@/features/room/RoomScreen";
import { FriendsOverlay } from "@/features/friends/FriendsOverlay";
import { IncomingInviteOverlay } from "@/features/room/IncomingInviteOverlay";
import { hydrateSettings, useGameStore } from "@/lib/game/store";
import { useNavigationStore, type AppView } from "@/lib/navigation/store";
import { unlockAudio } from "@/lib/game/audio";
import { initSocialNet } from "@/lib/social/online";

/** 游戏进行中的屏幕（在这些屏幕展示聊天/语音 dock） */
const GAMEPLAY_SCREENS = new Set([
  "identity",
  "play",
  "vote",
  "tally",
  "eliminate",
  "gameover",
]);

/** 走游戏 store 内部 screen 流程的顶层视图（home / game） */
const GAME_FLOW_VIEWS = new Set<AppView>(["home", "game"]);

export function GameApp() {
  const screen = useGameStore((s) => s.screen);
  const mode = useGameStore((s) => s.mode);
  const overlay = useGameStore((s) => s.overlay);
  const view = useNavigationStore((s) => s.view);

  useEffect(() => {
    hydrateSettings();
    initSocialNet(); // 恢复联机会话 + WS 事件路由（幂等）
    const lockLandscape = () => {
      const orientation = window.screen?.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      void orientation?.lock?.("landscape").catch(() => undefined);
    };
    lockLandscape();
    const onFirst = () => unlockAudio();
    window.addEventListener("pointerdown", onFirst, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onFirst);
      useGameStore.getState().dispose();
    };
  }, []);

  // 聊天/语音 dock 仅联机模式（本地模式 4 人共用设备，面对面交流）
  const showCommsDock =
    view === "game" && mode === "online" && GAMEPLAY_SCREENS.has(screen);

  return (
    <div className="game-root">
      <div className="game-shell">
        {GAME_FLOW_VIEWS.has(view) ? (
          <Screen key={screen} screen={screen} />
        ) : (
          <SocialScreens view={view} />
        )}
        {overlay === "rules" && <RulesOverlay />}
        {overlay === "settings" && <SettingsOverlay />}
        <FriendsOverlay />
        <IncomingInviteOverlay />
        {showCommsDock ? <GameCommsDock /> : null}
      </div>
    </div>
  );
}

/** 联机相关页面（登录/个人信息/多人入口/房间） */
function SocialScreens({ view }: { view: AppView }) {
  switch (view) {
    case "auth":
      return <AuthScreen />;
    case "profile":
      return <ProfileScreen />;
    case "mp-home":
      return <MultiplayerHomeScreen />;
    case "room":
      return <RoomScreen />;
    default:
      return null;
  }
}

function Screen({ screen }: { screen: string }) {
  switch (screen) {
    case "lobby":
      return <LobbyScreen />;
    case "identity":
      return <IdentityScreen />;
    case "play":
      return <PlayScreen />;
    case "vote":
      return <VoteScreen />;
    case "tally":
      return <TallyScreen />;
    case "eliminate":
      return <EliminateScreen />;
    case "gameover":
      return <GameOverScreen />;
    default:
      return <HomeScreen />;
  }
}
