import { IdCard, Lock, PenLine, UserRound } from "lucide-react";
import { useState } from "react";
import { PasswordField, TextField } from "@/components/ui/text-field";
import { getServerUrl } from "@/lib/net/config";
import { useSocialStore } from "@/lib/social/store";
import { AuthFooter, AuthLayout, type AuthMode } from "./AuthLayout";

export function RegisterScreen({ onModeChange }: { onModeChange: (mode: AuthMode) => void }) {
  const register = useSocialStore((s) => s.register);

  const [username, setUsername] = useState("");
  const [nickname, setNickname] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const hint = getServerUrl()
    ? "注册即登录 · 账号保存在你自己的服务器上"
    : "演示阶段：注册即登录，数据仅保存在本机";

  const submit = async () => {
    if (busy) return;
    if (confirm !== password) {
      setError("两次输入的密码不一致");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setError(await register(username, nickname, password));
    } catch {
      setError("注册失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      mode="register"
      onModeChange={onModeChange}
      footer={
        <AuthFooter
          label={busy ? "注册中…" : "注册并登录"}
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
      <TextField
        icon={<PenLine className="size-4" />}
        value={nickname}
        onChange={(e) => setNickname(e.target.value)}
        maxLength={12}
        placeholder="昵称（选填）"
        disabled={busy}
      />
      <PasswordField
        icon={<Lock className="size-4" />}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        maxLength={32}
        placeholder="密码（≥6 位）"
        autoComplete="new-password"
        visible={showPwd}
        onToggleVisible={() => setShowPwd((v) => !v)}
        disabled={busy}
      />
      <PasswordField
        icon={<IdCard className="size-4" />}
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        maxLength={32}
        placeholder="确认密码"
        autoComplete="new-password"
        visible={showPwd}
        onToggleVisible={() => setShowPwd((v) => !v)}
        onKeyDown={(e) => e.key === "Enter" && void submit()}
        disabled={busy}
      />
    </AuthLayout>
  );
}
