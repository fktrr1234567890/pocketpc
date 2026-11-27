# 掌上电脑 · PocketPC

把电脑软件装进手机：**横屏启动器 → 导入 .exe → 编译装载 → 云游戏式虚拟键鼠**。
一套界面，两种载体：浏览器里的预览版，和可打包成 APK 的 Android 工程。

> 定位：这是一个**能跑通全流程的装载器产品雏形**——界面、交互、状态机、PE 解析、应用管理、
> 控制层全部可用，并按标准 Android 工程打包。真正执行 Windows 程序所需的转译引擎（Wine + box64）
> 留出标准接入点，不随仓库分发（原因见 [docs/RUNTIME.md](docs/RUNTIME.md)）。

## 功能清单

| 需求 | 实现 | 代码位置 |
| --- | --- | --- |
| 进入应用即横屏 | `sensorLandscape` 锁定 + 沉浸式全屏 + 竖屏时旋转提示 | `MainActivity.java`、`css/app.css` |
| 应用列表，默认只有「导入应用」 | 空态列表只有导入卡片，导入成功后追加应用卡 | `js/app.js#renderLauncher` |
| 点导入 → 稍等 → 请求内存权限 | 1.4s 准备 → 「内存权限」授权弹窗（拒绝即取消） | `startImport` / `askMemoryPermission` |
| 授权后上传电脑程序文件 | 系统文件选择器（SAF），限定 .exe/.msi/.bat/.com | `onShowFileChooser`、`onFilePicked` |
| 上传后开始编译，完成后出现在列表并可打开 | 5 阶段编译流水线 + **真实 PE 头解析** + 注册列表 | `compileFlow`、`js/pe.js` |
| 打开时请求读取文件 → 加载内核 → 要求下载运行环境 | 启动授权 → 内核装载 → 缺少环境则弹下载（486 MB） | `launchFlow` / `loadKernel` / `missingRuntime` |
| 上方可拉出键盘、键鼠等操作键位（仿云游戏） | 下拉控制中心 + 虚拟键盘 + 触控板鼠标 + 可拖拽键位映射 | `index.html`、`initControlCenter` |

## 界面路线

```
┌──────────────────────────────────────────────────────────┐
│ 掌上电脑          运行环境未安装              20:33  ⚙     │  横屏顶栏
├──────────────────────────────────────────────────────────┤
│ ┌───────────┐ ┌───────────┐ ┌───────────┐                │
│ │     +     │ │  N        │ │  G        │  ← 应用卡片     │
│ │ 导入应用  │ │ setup.exe │ │ game.exe  │                │
│ └───────────┘ └───────────┘ └───────────┘                │
└──────────────────────────────────────────────────────────┘
点卡片 → 授权读取 → 加载内核 → (缺环境则下载) → 虚拟桌面
下拉顶部手柄 → 键盘 / 键鼠 / 键位 / 画质 / 全屏 / 退出
```

## 快速开始

**浏览器预览（最快，改完即看）**

```bash
# 任意本地服务器都行，直接双击也可以
open web/index.html          # macOS
xdg-open web/index.html      # Linux

# 想发一个链接给别人？打成单个自包含 HTML：
bash scripts/build-preview.sh   # 产物 build/pocketpc-preview.html
```

预览版是同一份代码：真实解析你选择的 PE 文件、真实写入应用列表（localStorage）、真实弹出授权与编译流程。
只有「下载运行环境」的进度是模拟的，原生壳里由 `RuntimeEngine` 接管。

**打包 APK**

```bash
# 方式一：本地 Gradle（需要 JDK 17 + Android SDK 34）
cd android && gradle assembleDebug
# 产物：android/app/build/outputs/apk/debug/app-debug.apk

# 方式二：GitHub Actions（推荐，无需本地环境）
# push 到 main，或在 Actions 页面手动触发 "build-apk"，在 Artifact 下载 pocketpc-debug-apk
```

Gradle 构建会自动把 `web/` 同步进 `assets/www`，所以 APK 的界面与浏览器完全一致；也可手动执行
`bash scripts/sync-web.sh`。

## 目录结构

```
web/                     界面与业务逻辑（唯一真源）
  index.html             启动器 / 运行界面 / 控制中心
  css/app.css            横屏布局、暗色主题、动效
  js/pe.js               真实 PE/COFF 解析、SHA-256、启动参数生成
  js/store.js            应用列表 / 运行环境 / 键位 / 画质的本地状态
  js/app.js              导入→编译→启动→控制的状态机
android/                 Android 工程（WebView 壳 + 原生桥）
  app/src/main/java/com/pocketpc/app/
    MainActivity.java    横屏沉浸式、文件选择器、返回键
    PocketBridge.java    window.PocketHost 桥（设备信息 / 全屏 / 下载）
    RuntimeEngine.java   Wine + box64 接入点（明确空实现）
docs/
  ARCHITECTURE.md         状态机、桥协议、数据模型
  RUNTIME.md             运行环境包格式与接入步骤
scripts/
  sync-web.sh            手动同步 web → assets
  build-preview.sh       打包单文件 HTML 预览
.github/workflows/android.yml  CI 打包 APK
```

## 编译阶段真的解析了什么

上传文件后不是画个进度条糊弄：`js/pe.js` 会读 DOS 头、校验 `PE\0\0` 签名，解析 COFF 的
Machine / 节数 / 时间戳、可选头的 ImageBase / 入口点 / 子系统、数据目录里的 .NET 标记，
再按节表逐条读出 `.text`、`.rdata` 等节区。拿到这些信息才生成启动参数：

```
WINEDEBUG=-all box64 wine NotepadSetup.exe -windowed
```

- x86 → `box86 + wine`（32 位）
- x64 → `box64 + wine`（64 位，ARM64 上动态转译）
- ARM64 → 原生执行

传错文件（比如把 zip 直接丢进来、或文件被加壳破坏）会在「校验 PE 结构」这一步**直接失败并给出具体原因**，
不会假装编译成功。

## 真实运行的边界（重要，不要跳过）

- 界面、装载、控制层已经完成；**执行 Windows 程序需要原生转译引擎**（Wine 9 + box64）。
  引擎发行包约 486 MB、来源与许可各异，仓库按「不内置、留接口」处理。
- 接入后仍有三条硬限制：x64 → ARM64 转译损耗（CPU 密集程序约慢 40%–70%）、
  需要 DirectX 的游戏要额外图形层（DXVK/VKD3D）、带内核驱动或反作弊的程序无法运行。
- 发布 APK 前请自行确认 Wine、box64 以及所运行软件的许可协议，勿分发无授权的商业软件。

接入步骤见 [docs/RUNTIME.md](docs/RUNTIME.md)，状态机与桥协议见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## Roadmap

- [ ] `RuntimeEngine` 接入 Wine + box64，把窗口画面通过 VirtualDisplay 回传到网页层
- [ ] 应用图标自动提取：从 PE 资源段读取 `.rsrc` 的 icon group
- [ ] 键位映射预设市场（FPS / RPG / 模拟经营）
- [ ] 多实例容器与存档快照

## License

MIT，见 [LICENSE](LICENSE)。仓库不含任何第三方引擎二进制。
