package com.pocketpc.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import android.webkit.URLUtil;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.util.Properties;

/**
 * 运行环境（Windows 转译层）的接入点。
 *
 * <p>本仓库不附带引擎二进制：Wine 与 box64/box86 的发行包体积大、许可与来源各异，
 * 需要由使用方自行准备并配置 {@link #RUNTIME_PACKAGE_URL}。</p>
 *
 * <p>接入步骤（详见 docs/RUNTIME.md）：
 * <ol>
 *   <li>准备 ARM64 版 Wine + box64 发行包（.zip），放到自有 CDN 上；</li>
 *   <li>把地址填到 {@link #RUNTIME_PACKAGE_URL}，并核对 {@link #RUNTIME_SIZE_BYTES}；</li>
 *   <li>下载完成后解压到 {@code files/runtime/}，写入 {@code installed.flag}；</li>
 *   <li>在 {@link #launch(Activity, String, String)} 里调用引擎（Exec 启动 wine 二进制，或 JNI 调用）。</li>
 * </ol>
 * </p>
 */
public final class RuntimeEngine {

    /** 引擎标识，网页与原生共用同一份命名。 */
    public static final String ENGINE_NAME = "Wine 9.0 (arm64) + box64 0.3.2";

    /** 运行环境包体积（用于校验下载结果）。 */
    public static final long RUNTIME_SIZE_BYTES = 486L * 1024L * 1024L;

    /**
     * 运行环境包地址。留空时网页下载流程会提示「未配置」，
     * 换成你自己的发行包地址即可打通真实下载。
     */
    public static final String RUNTIME_PACKAGE_URL = "";

    private static final String RUNTIME_DIR = "runtime";
    private static final String FLAG_FILE = "installed.flag";

    private RuntimeEngine() {
    }

    /** 运行环境是否已安装。 */
    public static boolean isInstalled(Context context) {
        return new File(new File(context.getFilesDir(), RUNTIME_DIR), FLAG_FILE).exists();
    }

    /** 安装时间（毫秒），未安装返回 0。 */
    public static long installedAt(Context context) {
        File flag = new File(new File(context.getFilesDir(), RUNTIME_DIR), FLAG_FILE);
        return flag.exists() ? flag.lastModified() : 0L;
    }

    /** 运行环境目录。 */
    public static File runtimeDir(Context context) {
        File dir = new File(context.getFilesDir(), RUNTIME_DIR);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    /** 用系统 DownloadManager 拉取运行环境包。 */
    public static void startDownload(Activity activity, String url) {
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            String fileName = URLUtil.guessFileName(url, null, "application/zip");
            request.setTitle("PocketPC 运行环境");
            request.setDescription("正在下载 " + ENGINE_NAME);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalFilesDir(activity,
                    Environment.DIRECTORY_DOWNLOADS, fileName);
            DownloadManager manager =
                    (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) {
                throw new IllegalStateException("DownloadManager 不可用");
            }
            manager.enqueue(request);
            Toast.makeText(activity, "已开始下载运行环境", Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(activity, "下载失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    /**
     * 启动一个已编译装载的程序。
     *
     * <p>当前实现是一个明确的空实现：抛异常而不是假装成功。
     * 接入 Wine + box64 之后，这里应该：
     * 1) 把 exe 复制到 runtime 的 drive_c 目录；
     * 2) 以 exec 方式启动 {@code box64 wine <exe>}，把 stdout/stderr 接到日志；
     * 3) 通过 SurfaceView / VirtualDisplay 把窗口画面回传给网页层（或直接渲染在原生层）。</p>
     *
     * @param exePath 程序在应用私有目录中的绝对路径
     * @param argv    由网页编译阶段生成的启动参数（见 PE.launchParams）
     */
    public static void launch(Activity activity, String exePath, String argv) {
        throw new UnsupportedOperationException(
                "运行环境未接入：请按 docs/RUNTIME.md 配置 " + ENGINE_NAME);
    }

    /** 读取运行环境元信息（可选）。 */
    public static Properties readMeta(Context context) {
        Properties props = new Properties();
        File meta = new File(new File(context.getFilesDir(), RUNTIME_DIR), "meta.properties");
        if (!meta.exists()) {
            return props;
        }
        try (FileInputStream in = new FileInputStream(meta)) {
            props.load(in);
        } catch (Exception ignored) {
            // ignore
        }
        return props;
    }
}
