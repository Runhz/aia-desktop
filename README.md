# 素问（Suwen）

基于 **Rust + Tauri v2 + Windows WebView2** 的轻量桌面 AI 助手：单文件可执行程序仅约 **12.1 MB**，兼顾低常驻内存与丝滑液态动效。

## 核心特性

- **极简原生架构**：纯 Rust 后端（全局快捷键、Win32 划词抓取、GDI 多屏截图、DPAPI 本地密钥加密、SSE 流式请求、托盘与单实例）+ 系统自带 WebView2，无需打包 Chromium。
- **水滴悬浮球 & 果冻弹开**：长按底部胶囊左侧星标即可扯出悬浮水滴小球，拖至屏幕任意位置松手后以**果冻弹性动画**弹开并自动置顶；收起时缩回原地小球，拖回底部居中或右键菜单可随时归位。
- **宣纸 / 暖炭 editorial 界面**：支持浅色「宣纸陶土」与深色「暖炭胡桃」主题切换、液态容器形变过渡、四角圆润无锯齿、空状态错落入场、文字飞入气泡、折叠思维链、KaTeX 数学公式与按需懒加载代码高亮。
- **划词快捷助手（`Ctrl+Q`）**：弹出单行 4 按钮胶囊（随心问 / 讲懂 / 翻译 / 提炼要点）。内置翻译自动强制关闭深度思考、静默清理 PDF 断行与连字符、支持 **`标准 | 学术`** 就地切换重译，并可选附带微软免 Key 快译参考（零常驻占用）。
- **全局截图框选（`Alt+S`）**：冻结当前显示器画面进行 DPI 感知框选，仅提供简洁 2 按钮胶囊：**`1 截图提问`**（吸入输入框作为附件）与 **`2 截图翻译`**（公式自动以 LaTeX 保留）。
- **多模型与本地安全存储**：支持 OpenAI 兼容接口（含 DeepSeek 深度思考与可选官方单次联网搜索）及 Anthropic Claude；API Key 使用 Windows DPAPI 本地加密保存，并无损兼容旧版 `%APPDATA%\AIA-Desktop-Studio` 的 `v10` 密钥与历史会话。
- **历史分组与筛选**：历史记录抽屉支持全文搜索、置顶、重命名、10 秒撤销删除，并提供 **`全部 | 对话 | 译文`** 分类筛选。

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl+Shift+C` | 唤起 / 聚焦「素问」 |
| `Ctrl+Q` | 划词弹出单行 4 按钮快捷胶囊 |
| `Alt+S` | 全屏冻结截图框选（提问 / 翻译） |
| `Ctrl+T` | 切换窗口置顶 |
| `Ctrl+\` | 切换标准 / 宽屏阅读 |
| `Ctrl+H` | 打开 / 关闭历史记录抽屉 |
| `Ctrl+,` | 打开 / 关闭设置 |
| `Ctrl+N` | 新建对话 |
| `Esc` | 关闭弹层 / 停止生成 / 收起或缩回悬浮小球 |

## 下载与运行

前往 [GitHub Releases](https://github.com/Runhz/aia-desktop/releases) 下载最新 `suwen.exe`，双击即可运行（需要 Windows 10/11 及系统内置 WebView2 Runtime）。

- 右键系统托盘图标可快速打开主窗口、触发截图、归位底部胶囊、锁定/解锁位置或开关开机自启。

## 从源码构建

环境要求：Windows 10/11、Node.js + pnpm、Rust（`x86_64-pc-windows-msvc`）与 Visual Studio Build Tools。

```powershell
# 1. 安装前端依赖并构建 dist/
pnpm install
pnpm typecheck
pnpm build

# 2. 编译 Rust Release 可执行文件（产物：src-tauri/target/release/suwen.exe）
cd src-tauri
cargo build --release
```

## 许可

[MIT License](./LICENSE)
