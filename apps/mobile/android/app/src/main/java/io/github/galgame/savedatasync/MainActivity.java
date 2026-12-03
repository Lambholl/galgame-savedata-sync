package io.github.galgame.savedatasync;

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

/** 应用主 Activity：按已保存主题启动，注册原生插件，并管理开屏动画的显示和退出。 */
public class MainActivity extends BridgeActivity {

  /** 屏幕最短边不小于这个值（dp）的设备支持横竖屏，其余设备锁竖屏。 */
  private static final int ROTATABLE_SMALLEST_WIDTH_DP = 600;

  private LaunchAnimation launchAnimation;
  private boolean isStartupContentReady;
  private boolean isSystemPickerOpen;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    applyOrientationPolicy(getResources().getConfiguration());
    // 在读取主题和创建插件之前处理读不懂的私有数据，后面的模块都按没有保存过的数据启动。
    AppDataRecovery.checkOnce(this);
    // 先按已保存主题设置夜间模式，窗口背景和启动画面随之取 values / values-night。
    AppPreferencesPlugin.applyStoredTheme(this);
    SplashScreen splash = SplashScreen.installSplashScreen(this);
    launchAnimation = new LaunchAnimation(AppPreferencesPlugin.shouldPlayLaunchAnimation(this));
    splash.setOnExitAnimationListener(launchAnimation::start);
    registerPlugin(LaunchAnimationPlugin.class);
    registerPlugin(AppPreferencesPlugin.class);
    registerPlugin(AppStoragePlugin.class);
    // 有数据由更新版本写入时网页只显示提示页；不注册其余插件，本机服务也就不会在加载插件时自动恢复。
    if (AppDataRecovery.newerData().isEmpty()) {
      registerPlugin(DirectoriesPlugin.class);
      registerPlugin(AllFilesAccessPlugin.class);
      registerPlugin(HttpTransfersPlugin.class);
      registerPlugin(SyncScansPlugin.class);
      registerPlugin(SyncBackupsPlugin.class);
      registerPlugin(SyncWritesPlugin.class);
      registerPlugin(SyncTransfersPlugin.class);
      registerPlugin(DeviceDiscoveryPlugin.class);
      registerPlugin(QrScannerPlugin.class);
      registerPlugin(LocalServicePlugin.class);
      registerPlugin(PosterPlugin.class);
      registerPlugin(GssIgnorePlugin.class);
    }
    super.onCreate(savedInstanceState);
    // Android 15 起系统强制窗口铺满，更低版本要主动开启；否则页面画不到系统栏下面，状态栏显示系统自己的颜色。
    EdgeToEdge.enable(this);
    applyLaunchAnimationSetting();
    ViewGroup decor = (ViewGroup) getWindow().getDecorView();
    // 系统回收后重建时，启动窗口可能是任务快照，开屏退出回调不一定到达。
    if (savedInstanceState == null) {
      launchAnimation.prepare(decor);
    } else {
      launchAnimation.replay(decor);
    }
  }

  /** 记录应用打开了系统界面（如文件夹选择器），从那里返回时不播放开屏动画。 */
  @Override
  @SuppressWarnings("deprecation")
  public void startActivityForResult(Intent intent, int requestCode, Bundle options) {
    // Capacitor 插件的 startActivityForResult 最终都经过这个方法。
    isSystemPickerOpen = true;
    try {
      super.startActivityForResult(intent, requestCode, options);
    } catch (RuntimeException cause) {
      // 界面没有打开，Activity 也就不会停止，留着标记会吞掉下一次从后台返回的动画。
      isSystemPickerOpen = false;
      throw cause;
    }
  }

  /** 按已保存的开屏动画开关设置最近任务里是否保留页面截图；只能在主线程调用。 */
  void applyLaunchAnimationSetting() {
    // 系统从后台恢复窗口时会先显示任务截图，也就是离开前的页面，然后才轮到开屏覆盖层；播放开屏动画时关掉截图。
    if (Build.VERSION.SDK_INT >= 33) {
      setRecentsScreenshotEnabled(!AppPreferencesPlugin.shouldPlayLaunchAnimation(this));
    }
  }

  /** 标记网页首屏已就绪，WebView 完成绘制后让开屏动画继续。 */
  void onStartupContentReady() {
    if (getBridge() == null) {
      return;
    }
    // 等 WebView 确认可绘制后再通知，避免开屏淡出时露出尚未渲染的背景。
    getBridge().getWebView().postVisualStateCallback(
      0,
      new WebView.VisualStateCallback() {
        @Override
        public void onComplete(long requestId) {
          isStartupContentReady = true;
          if (launchAnimation != null) {
            launchAnimation.contentReady();
          }
        }
      }
    );
  }

  /** 开屏动画开着时，从后台返回在下一次绘制前重新播放；从文件夹选择器返回时跳过。 */
  @Override
  public void onRestart() {
    super.onRestart();
    if (isSystemPickerOpen) {
      isSystemPickerOpen = false;
      return;
    }
    launchAnimation = new LaunchAnimation(AppPreferencesPlugin.shouldPlayLaunchAnimation(this));
    launchAnimation.replay((ViewGroup) getWindow().getDecorView());
    // 网页首屏就绪只通知一次；还没就绪时由 onStartupContentReady 继续。
    if (isStartupContentReady) {
      launchAnimation.contentReady();
    }
  }

  @Override
  public void onStop() {
    if (launchAnimation != null) {
      launchAnimation.stop();
    }
    super.onStop();
  }

  @Override
  public void onDestroy() {
    if (launchAnimation != null) {
      launchAnimation.stop();
    }
    super.onDestroy();
  }

  /** 按屏幕最短边决定是否允许旋转。 */
  private void applyOrientationPolicy(Configuration configuration) {
    setRequestedOrientation(
      configuration.smallestScreenWidthDp >= ROTATABLE_SMALLEST_WIDTH_DP
        ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    );
  }

  /** 重新判断是否允许旋转，并向页面发送只含明暗布尔值的 savedata:theme-change 事件。 */
  @Override
  public void onConfigurationChanged(Configuration configuration) {
    super.onConfigurationChanged(configuration);
    // 折叠屏展开或合上时最短边会变。
    applyOrientationPolicy(configuration);
    // Capacitor 让 Activity 自己处理 uiMode，部分 WebView 不刷新媒体查询，所以由原生发事件。
    if (getBridge() != null) {
      boolean isDark =
        (configuration.uiMode & Configuration.UI_MODE_NIGHT_MASK) ==
        Configuration.UI_MODE_NIGHT_YES;
      getBridge().triggerWindowJSEvent("savedata:theme-change", "{\"isDark\":" + isDark + "}");
    }
  }
}
