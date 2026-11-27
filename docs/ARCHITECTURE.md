# 架构说明

## 1. 一句话结构

```
Android 壳（横屏/全屏/SAF 文件选择/原生桥）
        └── WebView（assets/www = web/ 同一份代码）
                └── 状态机：Launcher → Import → Compile → Launch → Run
```

界面只写一遍：浏览器预览和 APK 用同一个 `web/` 目录，原生能力通过 `window.PocketHost` 注入。

## 2. 页面与状态机

```
                ┌─────────────────────────────────┐
                │  launcher（横屏应用列表）        │
                └───────┬──────────────┬──────────┘
           点「导入应用」            点应用卡片
                    │                  │
        ┌───────────▼────┐      ┌──────▼──────────────┐
        │ 准备导入 1.4s  │      │ 请求文件读取授权     │
        └───────┬────────┘      └──────┬───────────────┘
        ┌───────▼────────┐              │ 同意
        │ 内存权限弹窗   │        ┌─────▼──────────┐
        └───┬────────┬───┘        │ 加载容器内核   │
            │拒绝      │允许        └─────┬──────────┘
        ┌───▼───┐ ┌──▼──────────┐        │
        │ toast │ │ 系统文件选择 │        │
        └───────┘ └──┬───────────┘        │
                    │ .exe 等             │
             ┌──────▼──────────┐          │
             │ 编译装载（5 阶段）│         │
             └──────┬──────────┘          │
                    │ 成功                │
             ┌──────▼──────────┐          │
             │ 注册到应用列表  │          │
             └─────────────────┘          │
                                运行环境已装
             ┌────────────────────────────▼─┐
             │ run（虚拟桌面 + 控制层）       │
             └──────────────────────────────┘
```

运行环境缺失时，`Launch` 与 `Run` 之间插入「下载运行环境」弹窗，安装完成后自动进入 `run`。

### 编译流水线

| 阶段 | 真实动作 | 失败条件 |
| --- | --- | --- |
| 读取文件头 | 读前 1 MB（构造校验用） | 文件损坏 / 空文件 |
| 校验 PE 结构 | `MZ` + `PE\0\0` + 可选头 magic | 非 Windows 可执行文件 |
| 解析节表 | COFF 节表、子系统、COM 描述符（.NET） | 节表越界 |
| 生成启动参数 | box86/box64 + wine + 环境变量 | — |
| 注册应用 | 写入 localStorage，渲染卡片 | 存储配额不足 |

## 3. 数据模型（localStorage：`pocketpc.v1`）

```json
{
  "apps": [{
    "id": "app_mwyyirnc",
    "name": "NotepadSetup",
    "exeName": "NotepadSetup.exe",
    "size": 752,
    "arch": "x64 (AMD64)",
    "archTag": "64 位",
    "bits": 64,
    "engine": "box64 + wine",
    "isDotNet": false,
    "isDll": true,
    "subsystemName": "Windows GUI（图形界面）",
    "subsystemShort": "GUI",
    "entryPointVa": 5368713780,
    "imageBase": 5368709120,
    "sectionNames": [".text"],
    "sectionCount": 1,
    "digestAlgo": "SHA-256",
    "digest": "905eb111405d89e0ec6376116d976a6c9401347c0c5b80f7ff1ddf37bc0076a8",
    "params": {
      "env": "WINEDEBUG=-all",
      "engine": "box64",
      "argv": ["wine", "NotepadSetup.exe"],
      "full": "WINEDEBUG=-all box64 wine NotepadSetup.exe -windowed",
      "compat": "wine64",
      "note": "x64 指令经 box64 动态转译为 ARM64，性能损耗约 40%–70%"
    },
    "importedAt": 1795782701337
  }],
  "runtime": { "installed": true, "version": "Wine 9.0 (arm64) + box64 0.3.2", "installedAt": 1795782706882 },
  "keymaps": { "app_xxx": [{ "label": "W", "action": "key:KeyW", "x": 7, "y": 48 }] },
  "prefs": { "quality": "1080p", "fps": 60, "cursor": true }
}
```

- 键位坐标 `x/y` 是舞台百分比，拖动时按舞台尺寸换算，天然适配不同分辨率。
- 演示版只存元信息，不缓存 exe 本体；原生壳应把文件落在 `files/programs/` 并保存绝对路径。

## 4. 原生桥协议（`window.PocketHost`）

由 `PocketBridge.java` 通过 `addJavascriptInterface` 注入，全部方法返回字符串或简单类型。

| 方法 | 返回 | 用途 |
| --- | --- | --- |
| `info()` | JSON | 平台、系统版本、机型、ABI、内存、可用存储、引擎状态 |
| `setLandscape()` | void | 锁定 sensorLandscape（manifest 已锁，此处兜底） |
| `toggleFullscreen()` | void | 切换沉浸式全屏 |
| `downloadRuntime()` | void | 交给 `RuntimeEngine.startDownload` |
| `runtimeStatus()` | JSON | `installed` / `engine` / `installedAt` |
| `exitApp()` | void | 退出应用 |

网页侧向原生暴露 `window.PocketPC`：

| 方法 | 用途 |
| --- | --- |
| `launch(exeName)` | 从原生通知栏、外部 intent 直接进入某个应用 |
| `back()` | 原生返回键：运行中则退回列表，返回 `handled`/`noop` |
| `exportState()` / `importState(json)` | 状态导出、迁移 |

文件选择走标准 `<input type="file">`，由 `WebChromeClient.onShowFileChooser` 接到 `ACTION_OPEN_DOCUMENT`；
WebView 自带 File API，所以 PE 解析在网页层完成，原生只负责给到 URI。

## 5. 控制层

- **控制中心**：舞台顶部下拉手柄 → 键盘 / 键鼠 / 键位 / 画质 / 全屏 / 退出。
- **虚拟键盘**：5 行 72 键（F1–F4、数字、字母、修饰键、方向键），按下高亮并把组合键打到舞台状态条。
- **触控板**：单指点按 = 左键，拖动 = 指针移动（1.7 倍灵敏度），右键 / 滚轮独立按钮。
- **键位映射**：`keymap-layer` 上的圆形按钮，编辑态可拖拽，位置按百分比存 localStorage，逐应用独立。

## 6. 已知限制

- 浏览器预览无法真正执行 exe；`RuntimeEngine` 抛 `UnsupportedOperationException` 是刻意设计，避免假成功。
- WebView 里 `crypto.subtle` 可能不可用（`file://` 非安全上下文），此时校验值退化为 FNV-1a，界面会明示算法名。
- 大文件只解析前 1 MB 头部、哈希前 32 MB，界面标注「抽样」。
