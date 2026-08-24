package com.local.undercover;

import android.os.Bundle;
import android.view.ViewGroup;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setupImmersiveFullscreen();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Capacitor Bridge.onResume 可能触发 insets 重新分发，重新收敛到沉浸式
        setupImmersiveFullscreen();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // 系统栏被手势临时呼出后，重新进入沉浸式，保证所有页面始终全屏
        if (hasFocus) {
            setupImmersiveFullscreen();
        }
    }

    /**
     * 真正的 Android 沉浸式全屏（Immersive Sticky）：
     * - 隐藏状态栏与导航栏（时间/电池/信号不再显示）
     * - Edge-to-edge：内容从屏幕最顶延伸到最底，无白边/黑边
     * - 滑动手势只会临时呼出系统栏，稍后自动重新隐藏
     */
    private void setupImmersiveFullscreen() {
        ViewGroup decorView = (ViewGroup) getWindow().getDecorView();
        // 先让内容绘制到系统栏区域之下（edge-to-edge），再隐藏系统栏
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), decorView);
        controller.hide(WindowInsetsCompat.Type.systemBars());
        // 沉浸式粘性模式：手势临时呼出的系统栏会悬浮显示并自动消失
        controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
