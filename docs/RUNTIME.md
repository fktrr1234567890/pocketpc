# 运行环境接入指南

> 结论先说：本仓库交付界面、装载器、控制层；执行 Windows 程序依赖原生转译引擎。
> 引擎二进制不在仓库里，需要你按下面的约定准备并接入。

## 1. 为什么不在仓库里

- 体积：Wine + box64 发行包约 486 MB，塞进 Git 会拖垮克隆与 CI。
- 许可：Wine 为 LGPL，box64 为 MIT，但发行包往往还混了各类 DLL、字体、图形层，来源需逐个确认。
- 安全：来源不明的预编译包不应随应用一起打包分发。

## 2. 运行环境包约定

打包成 zip，解压到 `context.getFilesDir()/runtime/`：

```
runtime/
  meta.properties        name/version/engine/arch/minSdk
  bin/box64              ARM64 转译器
  bin/wine               启动脚本或 ELF
  lib/wine/...            Wine 运行时
  prefix-template/        首次启动时复制成 prefix（C: 盘骶架）
  installed.flag          安装完成后写入（RuntimeEngine 以它判断已安装）
```

`meta.properties` 示例：

```properties
name=PocketPC Runtime
engine=Wine 9.0 (arm64) + box64 0.3.2
arch=arm64-v8a
minSdk=26
sizeBytes=509607936
```

## 3. 接入步骤

1. **配置下载地址**
   `android/app/src/main/java/com/pocketpc/app/RuntimeEngine.java`

   ```java
   public static final String RUNTIME_PACKAGE_URL = "https://your-cdn.example/runtime-arm64.zip";
   public static final long RUNTIME_SIZE_BYTES = 486L * 1024L * 1024L;
   ```

   留空时，网页点「立即下载」只会提示未配置——这是刻意的，避免出现一个假的下载成功。

2. **下载与安装**
   现有实现用系统 `DownloadManager` 排队下载到外部下载目录。建议改为应用内下载器，
   这样能拿到进度回调并通过 `PocketBridge` 回传网页（替换掉预览版的模拟进度）。

3. **解压与校验**
   下载完成后校验大小 + SHA-256，解压到 `runtime/`，最后写入 `installed.flag`。
   `RuntimeEngine.installedAt()` 直接读这个文件的时间戳。

4. **实现 launch**

   ```java
   public static void launch(Activity activity, String exePath, String argv) {
       // 1) 复制 exe 到 runtime/prefix/drive_c/Program Files/<name>/
       // 2) ProcessBuilder 启动 box64 wine <exe>，注入 argv / DISPLAY / WINEPREFIX
       // 3) 把 stdout/stderr 接到 WebView 日志（window.PocketPC.log）
       // 4) 画面回传：VirtualDisplay + Surface，或直接把 SurfaceView 交给网页层占位
   }
   ```

   目前这个方法**故意抛异常**：宁可报「未接入」，也不要假装程序跑起来了。

5. **画面回传（两种路线）**
   - **原生 Surface 路线**：网页的 `#stage` 只做控制层，画面由 `SurfaceView` 叠在下层，
     键鼠事件通过 `dispatchKeyEvent` / `dispatchGenericMotionEvent` 投给引擎。性能最好。
   - **VirtualDisplay 路线**：`VirtualDisplay` + `ImageReader` 取帧，编码成 H.264 用 `MediaCodec` 解码回 WebView，
     便于做多实例和远程串流，但多一层延迟。

## 4. 性能与兼容预期

| 程序类型 | 预期 | 说明 |
| --- | --- | --- |
| 32 位老软件 / 工具类 | 可用 | box86 + wine，CPU 密集型偏慢 |
| 64 位办公软件 | 基本可用 | box64 转译，启动 10–30 秒 |
| 2D 游戏（GDI/DirectDraw） | 可用 | 需要 ddraw 兼容层 |
| 3D 游戏（DX9/11） | 视设备 | 需 DXVK/VKD3D，骁龙 8 系体验最好 |
| 带内核驱动 / 反作弊 | 不可用 | 无驱动加载能力，属硬限制 |

## 5. 合规提醒

- 只运行你拥有授权的软件；不要分发商业软件的安装包。
- 引擎与图形层按各自许可随包发布，保留 LICENSE 与版权声明。
- 应用商店上架时，「在手机上运行电脑程序」属于需要重点说明的能力，提前准备合规材料。
