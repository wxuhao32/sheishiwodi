import { Lock, UserRound } from "lucide-react";
import { useState } from "react";
import { PasswordField, TextField } from "@/components/ui/text-field";
import { getServerUrl } from "@/lib/net/config";
import { useSocialStore } from "@/lib/social/store";
import { AuthFooter, AuthLayout, type AuthMode } from "./AuthLayout";

export function LoginScreen({ onModeChange }: { onModeChange: (mode: AuthMode) => void }) {
  const login = useSocialStore((s) => s.login);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const hint = getServerUrl()
    ? "连接服务器验证账号 · 密码经哈希存储，服务器不保存明文"
    : "演示阶段：任意账号密码均可登录，数据仅保存在本机";

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setError(await login(username, password));
    } catch {
      setError("登录失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      mode="login"
      onModeChange={onModeChange}
      footer={
        <AuthFooter
          label={busy ? "登录中…" : "登录"}
          onSubmit={() => void submit()}
          error={error}
          hint={hint}
          disabled={busy}
        />
      }
    >
      <TextField
        icon={<UserRound className="size-4" />}
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        maxLength={16}
        placeholder="用户名"
        autoComplete="username"
        disabled={busy}
      />
      <PasswordField
        icon={<Lock className="size-4" />}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        maxLength={32}
        placeholder="密码"
        autoComplete="current-password"
        visible={showPwd}
        onToggleVisible={() => setShowPwd((v) => !v)}
        onKeyDown={(e) => e.key === "Enter" && void submit()}
        disabled={busy}
      />
    </AuthLayout>
  );
}
