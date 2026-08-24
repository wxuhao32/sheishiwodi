import { Check, Globe, Loader2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getServerUrl, setServerUrl } from "@/lib/net/config";
import { loadAuth } from "@/lib/net/tokens";
import { wsManager } from "@/lib/net/ws";
import { cn } from "@/lib/utils";

type CheckState = "idle" | "checking" | "ok" | "fail";

/**
 * 联机服务器设置弹层（登录前/登录后均可进入）：
 *
 * - 输入服务器地址（本机 http://192.168.x.x:8000 或公网 https://xxxx.trycloudflare.com）
 * - 保存时用 /api/health 探测连通性
 * - 已登录时保存后立即重连 WebSocket
 * - 清空地址 = 回到本地演示模式
 */
export function ServerSettingsOverlay({ onClose }: { onClose: () => void }) {
  const [draft, setDraft] = useState(getServerUrl());
  const [state, setState] = useState<CheckState>("idle");
  const [message, setMessage] = useState<string | null>(null);

  const trimmed = draft.trim();

  const pingHealth = async (base: string): Promise<boolean> => {
    try {
      const res = await fetch(`${base}/api/health`, { method: "GET" });
      return res.ok;
    } catch {
      return false;
    }
  };

  const save = async () => {
    const url = trimmed.replace(/\/+$/, "");
    if (!url) {
      // 清空 → 演示模式
      setServerUrl("");
      wsManager.disconnect();
      setState("idle");
      setMessage("已切换为本地演示模式");
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      setState("fail");
      setMessage("地址需以 http:// 或 https:// 开头");
      return;
    }
    setState("checking");
    setMessage(null);
    const ok = await pingHealth(url);
    if (!ok) {
      setState("fail");
      setMessage("无法连接服务器，请确认地址与网络");
      return;
    }
    setServerUrl(url);
    setState("ok");
    setMessage("已保存 · 服务器连接正常");
    // 已登录 → 立即建立 WebSocket（未登录则登录后自动连接）
    if (loadAuth()) {
      wsManager.disconnect();
      wsManager.connect();
    }
  };

  return (
    <div
      className="overlay-in absolute inset-0 z-50 flex items-center justify-center bg-fg/20 px-8"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal
        aria-label="服务器设置"
        className="panel-in relative flex w-[min(480px,88%)] flex-col gap-4 rounded-3xl bg-surface p-6 shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Globe className="size-5" />
            </span>
            <div>
              <h2 className="font-display text-xl">联机服务器</h2>
              <p className="text-micro text-muted">连接你电脑上的谁是卧底服务器</p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭">
            <X className="size-5" />
          </Button>
        </div>

        <div className="flex gap-2">
          <input
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setState("idle");
              setMessage(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && void save()}
            spellCheck={false}
            autoCapitalize="off"
            placeholder="https://xxxx.trycloudflare.com"
            className="h-11 min-w-0 flex-1 rounded-xl bg-surface-2 px-4 text-sm text-fg shadow-[var(--shadow-press)] outline-none placeholder:text-subtle focus:ring-2 focus:ring-ring/30"
          />
          <Button onClick={() => void save()} disabled={state === "checking"}>
            {state === "checking" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Check className="size-4" />
            )}
            保存
          </Button>
        </div>

        {message ? (
          <p
            className={cn(
              "text-micro leading-relaxed",
              state === "fail" ? "text-undercover" : "text-muted",
            )}
          >
            {message}
          </p>
        ) : (
          <p className="text-micro leading-relaxed text-subtle">
            局域网填电脑 IP（如 http://192.168.1.100:8000），
            外网填 Cloudflare Tunnel 地址。清空则使用本地演示模式。
          </p>
        )}
      </div>
    </div>
  );
}
