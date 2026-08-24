import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.local.undercover',
  appName: '谁是卧底',
  webDir: '.vercel/output/static',
  plugins: {
    /**
     * 沉浸式全屏修复：
     * - hidden: true   —— 阻止内置 SystemBars 插件在启动时主动「显示」系统栏
     *                     （这是状态栏时隐时现的来源之一）
     * - insetsHandling: "disable" —— 阻止插件在 Android 15+ 上给 WebView 容器加
     *                     systemBars padding（这是顶部白边的来源）。insets 全部交由
     *                     MainActivity 的 WindowInsetsController 统一管理。
     */
    SystemBars: {
      hidden: true,
      insetsHandling: 'disable',
    },
  },
};

export default config;
