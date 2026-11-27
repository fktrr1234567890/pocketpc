package com.pocketpc.app;

import android.app.Activity;
import android.content.Context;
import android.os.Build;
import android.os.StatFs;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;

/**
 * 注入到 WebView 的原生桥，网页里以 window.PocketHost 访问。
 * 所有方法都必须返回可被 JSON.parse 的字符串或简单类型。
 */
public class PocketBridge {

    private final Activity activity;
    private final WebView webView;

    public PocketBridge(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    /** 设备信息：网页用它渲染顶栏状态。 */
    @JavascriptInterface
    public String info() {
        JSONObject json = new JSONObject();
        try {
            json.put("platform", "Android");
            json.put("osVersion", Build.VERSION.RELEASE);
            json.put("model", Build.MANUFACTURER + " " + Build.MODEL);
            json.put("abi", Build.SUPPORTED_ABIS.length > 0 ? Build.SUPPORTED_ABIS[0] : "unknown");
            json.put("sdk", Build.VERSION.SDK_INT);
            json.put("ram", totalRam());
            json.put("storage", freeStorage());
            json.put("native", true);
            json.put("engine", RuntimeEngine.ENGINE_NAME);
            json.put("runtimeInstalled", RuntimeEngine.isInstalled(activity));
        } catch (Exception ignored) {
            // JSONObject 不会因为这些字段失败
        }
        return json.toString();
    }

    /** 横屏：Activity 已在 manifest 里锁定 sensorLandscape，这里再兜底一次。 */
    @JavascriptInterface
    public void setLandscape() {
        activity.runOnUiThread(() ->
                activity.setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE));
    }

    /** 全屏切换（隐藏状态栏/导航栏）。 */
    @JavascriptInterface
    public void toggleFullscreen() {
        activity.runOnUiThread(() -> {
            if (activity instanceof MainActivity) {
                MainActivity main = (MainActivity) activity;
                main.applyImmersive(!main.isImmersiveMode());
            }
        });
    }

    /** 运行环境下载：由原生层接管（DownloadManager / 应用内下载器）。 */
    @JavascriptInterface
    public void downloadRuntime() {
        activity.runOnUiThread(() -> {
            if (RuntimeEngine.RUNTIME_PACKAGE_URL.isEmpty()) {
                Toast.makeText(activity,
                        "运行环境包地址未配置，请按 docs/RUNTIME.md 接入",
                        Toast.LENGTH_LONG).show();
                return;
            }
            RuntimeEngine.startDownload(activity, RuntimeEngine.RUNTIME_PACKAGE_URL);
        });
    }

    /** 运行环境状态查询。 */
    @JavascriptInterface
    public String runtimeStatus() {
        JSONObject json = new JSONObject();
        try {
            json.put("installed", RuntimeEngine.isInstalled(activity));
            json.put("engine", RuntimeEngine.ENGINE_NAME);
            json.put("installedAt", RuntimeEngine.installedAt(activity));
        } catch (Exception ignored) {
            // ignore
        }
        return json.toString();
    }

    /** 退出应用（网页点「退出」时调用）。 */
    @JavascriptInterface
    public void exitApp() {
        activity.runOnUiThread(activity::finish);
    }

    // ---------------- 设备指标 ----------------

    private long totalRam() {
        try {
            android.app.ActivityManager am =
                    (android.app.ActivityManager) activity.getSystemService(Context.ACTIVITY_SERVICE);
            android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
            if (am != null) {
                am.getMemoryInfo(mi);
                return mi.totalMem;
            }
        } catch (Exception ignored) {
        }
        return 0;
    }

    private long freeStorage() {
        try {
            File dir = activity.getFilesDir();
            StatFs stat = new StatFs(dir.getAbsolutePath());
            return stat.getAvailableBytes();
        } catch (Exception ignored) {
            return 0;
        }
    }
}
