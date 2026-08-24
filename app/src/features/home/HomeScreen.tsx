import { ChevronRight, UserRound, Users } from "lucide-react";
import { BrandMark } from "@/components/game/BrandMark";
import { Avatar } from "@/components/game/Avatar";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/lib/game/store";
import { useSocialStore } from "@/lib/social/store";

export function HomeScreen() {
  const openLobby = useGameStore((s) => s.openLobby);
  const setOverlay = useGameStore((s) => s.setOverlay);
  const user = useSocialStore((s) => s.user);
  const openAuth = useSocialStore((s) => s.openAuth);
  const openProfile = useSocialStore((s) => s.openProfile);
  const openMpHome = useSocialStore((s) => s.openMpHome);

  const enterMp = () => {
    // 未登录时先进入登录页，登录成功后自动跳转四人游玩入口
    if (user) openMpHome();
    else openAuth("mp-home");
  };

  return (
    <div className="screen-enter relative flex h-full items-center justify-center gap-[6%] px-[6%] py-[6%]">
      {/* 用户入口（右上角） */}
      <button
        type="button"
        onClick={user ? openProfile : () => openAuth("home")}
        className="absolute top-[3%] right-[3%] flex items-center gap-2 rounded-full bg-surface py-1.5 pr-3.5 pl-1.5 shadow-[var(--shadow-press)] transition-[transform,background-color] duration-150 ease-[var(--ease-press)] hover:bg-surface-2 active:scale-[0.96]"
      >
        {user ? (
          <>
            <Avatar id={user.avatar} size={30} />
            <span className="max-w-[8rem] truncate text-sm font-medium">{user.name}</span>
            <ChevronRight className="size-4 text-subtle" />
          </>
        ) : (
          <>
            <span className="flex size-[30px] items-center justify-center rounded-full bg-primary-soft text-primary">
              <UserRound className="size-4" />
            </span>
            <span className="text-sm font-medium">登录 / 注册</span>
          </>
        )}
      </button>

      <div className="flex w-[38%] max-w-sm items-center justify-center">
        <BrandMark className="h-[min(100%,240px)] w-auto max-w-full" />
      </div>
      <div className="stagger-in flex w-[46%] max-w-md flex-col items-start">
        <p className="text-micro tracking-[0.42em] text-muted">本地游玩 · 四人联机</p>
        <h1 className="mt-2 font-display text-hero leading-none tracking-tight text-fg">
          谁是卧底
        </h1>
        <p className="mt-3 max-w-[22rem] text-sm leading-relaxed text-muted">
          找出那个拿了不同词语的人。描述、观察、投票。
        </p>
        <div className="mt-7 flex w-full max-w-[10.5rem] flex-col gap-3">
          <Button size="lg" className="w-full" onClick={() => openLobby()}>
            本地游玩
          </Button>
          <Button size="lg" variant="tonal" className="w-full" onClick={enterMp}>
            <Users className="size-4" />
            四人联机
          </Button>
        </div>
        <p className="mt-3 max-w-[14rem] text-micro leading-relaxed text-subtle">
          本地游玩：同一台设备，4 人轮流查看身份。
          四人联机：每人一台设备，在线对战。
        </p>
        <div className="mt-4 flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => setOverlay("rules")}>
            游戏规则
          </Button>
          <span className="text-subtle">·</span>
          <Button variant="ghost" size="sm" onClick={() => setOverlay("settings")}>
            设置
          </Button>
        </div>
      </div>
    </div>
  );
}
