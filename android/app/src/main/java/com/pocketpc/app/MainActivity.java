package com.pocketpc.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * PocketPC 原生壳。
 *
 * 职责只有四个：
 * 1) 横屏 + 沉浸式全屏，保持屏幕常亮；
 * 2) 用 WebView 承载 assets/www 里的界面（与 web/ 目录同源、同一套代码）；
 * 3) 把 <input type="file"> 接到系统文件选择器（SAF），让用户能选到 .exe；
 * 4) 向网页注入 PocketHost 桥（设备信息、横屏、全屏、运行环境下载）。
 *
 * 真正的 Windows 程序执行由 {@link RuntimeEngine} 负责，接入方式见 docs/RUNTIME.md。
 */
public class MainActivity extends Activity {

    private static final int REQ_PICK_FILE = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> pendingFileCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        applyImmersive(true);

        webView = new WebView(this);
        setContentView(webView);
        webView.setBackgroundColor(0xFF080B12);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100);

        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (pendingFileCallback != null) {
                    pendingFileCallback.onReceiveValue(null);
                }
                pendingFileCallback = callback;
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "application/vnd.microsoft.portable-executable",
                            "application/x-msdownload",
                            "application/x-msi",
                            "application/octet-stream",
                            "*/*"
                    });
                    startActivityForResult(intent, REQ_PICK_FILE);
                    return true;
                } catch (Exception e) {
                    pendingFileCallback = null;
                    Toast.makeText(MainActivity.this, "无法打开文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        webView.addJavascriptInterface(new PocketBridge(this, webView), "PocketHost");
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    void applyImmersive(boolean on) {
        View decor = getWindow().getDecorView();
        if (!on) {
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            return;
        }
        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    /** 注意：不能叫 isImmersive()，Activity 已有同名 public 方法，会编译失败。 */
    boolean isImmersiveMode() {
        int flags = getWindow().getDecorView().getSystemUiVisibility();
        return (flags & View.SYSTEM_UI_FLAG_FULLSCREEN) != 0;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_PICK_FILE || pendingFileCallback == null) {
            return;
        }
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {
                // 部分文件提供方不支持持久化授权，仅本次可读即可
            }
            result = new Uri[]{uri};
        }
        pendingFileCallback.onReceiveValue(result);
        pendingFileCallback = null;
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){ if(window.PocketPC && PocketPC.back){ return PocketPC.back(); } return 'noop'; })()",
                    value -> {
                        if ("\"noop\"".equals(value)) {
                            finish();
                        }
                    });
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyImmersive(true);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("PocketHost");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
