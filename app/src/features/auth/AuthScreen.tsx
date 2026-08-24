import { useState } from "react";
import { LoginScreen } from "./LoginScreen";
import { RegisterScreen } from "./RegisterScreen";
import type { AuthMode } from "./AuthLayout";

/** 登录/注册组合根：持有 tab 状态，切换时卡片外壳尺寸保持不变 */
export function AuthScreen() {
  const [mode, setMode] = useState<AuthMode>("login");

  return mode === "login" ? (
    <LoginScreen onModeChange={setMode} />
  ) : (
    <RegisterScreen onModeChange={setMode} />
  );
}
