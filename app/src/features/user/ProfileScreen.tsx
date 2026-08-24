import { useState } from "react";
import { AtSign, Globe, Pencil, UserRound, Users } from "lucide-react";
import { AppBar } from "@/components/game/AppBar";
import { Avatar } from "@/components/game/Avatar";
import { Button } from "@/components/ui/button";
import { useKeyboardReveal } from "@/lib/keyboard/ime";
import { getServerUrl } from "@/lib/net/config";
import { useSocialStore } from "@/lib/social/store";
import { ServerSettingsOverlay } from "./ServerSettingsOverlay";

export function ProfileScreen() {
  const user = useSocialStore((s) => s.user);
  const netOnline = useSocialStore((s) => s.netOnline);
  const updateName = useSocialStore((s) => s.updateName);
  const logout = useSocialStore((s) => s.logout);
  const backToHome = useSocialStore((s) => s.backToHome);
  const openFriends = useSocialStore((s) => s.openFriends);

  const [nameDraft, setNameDraft] = useState(user?.name ?? "");
  const [saved, setSaved] = useState(false);
  const [serverOpen, setServerOpen] = useState(false);

  // 键盘弹出时仅上移「修改昵称」卡片，AppBar 与资料卡保持稳定
  const nameCardRef = useKeyboardReveal<HTMLDivElement>();

  if (!user) return null;

  const serverUrl = getServerUrl();

  const saveName = () => {
    const next = nameDraft.trim();
    if (!next || next === user.name) return;
    updateName(next);
    setSaved(true);
    setTimeout(() => setSaved(false), 1600);
  };

  return (
    <div className="screen-enter flex h-full flex-col px-[4%] py-[3.5%]">
      <AppBar
        title="个人信息"
        subtitle={netOnline ? "联机账号 · 数据保存在服务器" : "演示账号 · 数据仅保存在本机"}
        onBack={backToHome}
        right={
          <Button variant="ghost" onClick={logout}>
            退出登录
          </Button>
        }
      />

      <div className="stagger-in mt-4 flex min-h-0 flex-1 gap-4">
        {/* 左：资料卡 */}
        <div className="flex w-[30%] min-w-0 flex-col items-center justify-center rounded-3xl bg-surface px-6 py-4 text-center shadow-[var(--shadow-card)]">
          <Avatar id={user.avatar} size={88} />
          <h2 className="mt-3 font-display text-2xl text-fg">{user.name}</h2>
          {netOnline && user.uid6 ? (
            <p className="mt-1 text-xs text-muted">
              ID：<span className="font-medium tabular-nums tracking-[0.12em] text-fg">{user.uid6}</span>
            </p>
          ) : (
            <p className="mt-1 text-micro tabular-nums text-subtle">ID {user.id}</p>
          )}
          <p className="mt-3 text-xs leading-relaxed text-muted">{user.bio}</p>
        </div>

        {/* 右：联机/统计 + 编辑 + 好友 */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {/* 联机：服务器状态；演示：统计 */}
          <button
            type="button"
            onClick={() => setServerOpen(true)}
            className="flex items-center gap-3 rounded-3xl bg-surface px-5 py-4 text-left shadow-[var(--shadow-card)] transition-transform duration-150 ease-[var(--ease-press)] enabled:active:scale-[0.98] hover:bg-surface-2"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Globe className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">联机服务器</p>
              <p className="truncate text-xs text-muted">
                {serverUrl ? serverUrl : "未配置 · 当前为本地演示模式"}
              </p>
            </div>
            <span
              className={
                "flex shrink-0 items-center gap-1.5 text-micro " +
                (netOnline ? "text-civilian" : "text-subtle")
              }
            >
              <span
                className={
                  "size-1.5 rounded-full " + (netOnline ? "bg-civilian" : "bg-subtle")
                }
              />
              {netOnline ? "已连接" : "未连接"}
            </span>
          </button>

          {netOnline ? (
            /* 联机：账号信息（暂无改名接口） */
            <div className="flex flex-1 items-center gap-3 rounded-3xl bg-surface px-5 py-4 shadow-[var(--shadow-card)]">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <AtSign className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">登录账号</p>
                <p className="truncate text-xs text-muted">{user.bio}</p>
              </div>
            </div>
          ) : (
            /* 昵称修改（演示模式） */
            <div
              ref={nameCardRef}
              className="flex flex-1 items-center gap-3 rounded-3xl bg-surface px-5 py-4 shadow-[var(--shadow-card)]"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Pencil className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">修改昵称</p>
                  <p className="text-xs text-muted">将展示在房间与聊天中</p>
                </div>
              </div>
              <input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={12}
                placeholder="输入新昵称"
                className="h-10 w-[9rem] rounded-xl bg-surface-2 px-3 text-sm text-fg shadow-[var(--shadow-press)] outline-none placeholder:text-subtle focus:ring-2 focus:ring-ring/30"
              />
              <Button
                size="sm"
                variant={saved ? "secondary" : "tonal"}
                onClick={saveName}
                disabled={!nameDraft.trim() || nameDraft.trim() === user.name}
              >
                {saved ? "已保存" : "保存"}
              </Button>
            </div>
          )}

          {/* 好友列表入口 */}
          <button
            type="button"
            onClick={() => openFriends("browse")}
            className="flex items-center gap-3 rounded-3xl bg-surface px-5 py-4 text-left shadow-[var(--shadow-card)] transition-transform duration-150 ease-[var(--ease-press)] enabled:active:scale-[0.98] hover:bg-surface-2"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Users className="size-4" />
            </span>
            <div className="flex-1">
              <p className="text-sm font-medium">好友列表</p>
              <p className="text-xs text-muted">
                {netOnline ? "搜索添加好友，联机时快速邀请" : "查看在线状态，联机时快速邀请"}
              </p>
            </div>
            <UserRound className="size-4 text-subtle" />
          </button>
        </div>
      </div>

      {serverOpen ? <ServerSettingsOverlay onClose={() => setServerOpen(false)} /> : null}
    </div>
  );
}
