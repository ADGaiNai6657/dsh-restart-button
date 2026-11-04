# dsh-restart-button

给 **DeepSeek Harness（DSH）桌面客户端** 的左侧边栏加一个「重启 DSH」按钮：点一下 → 确认 → 客户端自动退出并重新启动。确认框支持键盘：**Enter 确认，空格取消**。

```
┌────────────────────────────┐
│  DeepSeek Harness          │
│  ＋ 新会话                  │
│  ▦ 插件                     │
│  ◷ 定时任务                 │
│                            │
│  工作区 / 会话列表 …        │
│                            │
│  ⟳ 重启 DSH   ← 新增        │  ← 在侧边栏底部，设置齿轮之上
│  ⚙ 设置                     │
└────────────────────────────┘
```

侧边栏收起成窄条时，按钮只显示图标，鼠标悬停有提示。

## 兼容性

| 平台 | 状态 |
|---|---|
| Windows 10 / 11（官方桌面客户端，Electron） | 支持 |
| macOS（官方桌面客户端，Electron） | 支持 |
| Linux 桌面版 | 理论上可用（同一套实现，未实测） |
| `dsh web`（终端里启动的网页版） | **不支持自动重启**，按钮会提示手动重启 |

要求 DSH ≥ 0.2.1（在 `0.2.1-rc.5` 上开发）。

键盘快捷键与平台无关：同一份 DOM 键盘实现，Windows / macOS / Linux 行为一致
（小键盘 `NumpadEnter`、老引擎的 `"Spacebar"`、`keyCode` 回退、输入法组字都已处理）。

## 为什么需要它

DSH 桌面端没有「重启」入口。插件管理器装完新插件只会提示「请重启 DSH 使更改生效」，
而 macOS/Windows 上关窗口通常是隐藏到托盘，不是退出。

## 安装

桌面端读的是 `desktop` profile（`~/.dsh/profiles/desktop`，macOS 同路径），
而 `dsh plugin` 命令按设计**拒绝**操作这个 profile，所以不能 `dsh plugin --profile desktop add`。

### 方式一：本机安装（推荐）

```bash
# 1) 把本仓库放到一个固定位置（示例）
git clone https://github.com/ADGaiNai6657/dsh-restart-button ~/dsh-plugins/dsh-restart-button

# 2) 在 profile 里登记依赖（link: 指向仓库目录）
#    ~/.dsh/profiles/desktop/package.json
#      dependencies 里加: "dsh-restart-button": "link:<仓库绝对路径>"
#      dsh.profile.bundles 里加: "dsh-restart-button"

# 3) 在 profile 的 node_modules 里建链接（等价于 pnpm install 做的事）
ln -s <仓库绝对路径> ~/.dsh/profiles/desktop/node_modules/dsh-restart-button   # macOS/Linux
# Windows（无需管理员，cmd）：
#   mklink /J "%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-restart-button" "<仓库绝对路径>"

# 4) 重启一次 DSH（这一次要手动），按钮就会出现
```

### 方式二：直接放进 profile

把本仓库复制到 `~/.dsh/profiles/desktop/plugins/dsh-restart-button`，
把 `"dsh-restart-button": "link:./plugins/dsh-restart-button"` 写进依赖，并在
`dsh.profile.bundles` 里加上 `"dsh-restart-button"`，然后建好 `node_modules` 链接并重启一次。

> 安装后如果侧边栏没有出现按钮，先确认这三点：
> 1. `~/.dsh/profiles/desktop/package.json` 的 `dsh.profile.bundles` 里有 `dsh-restart-button`；
> 2. `~/.dsh/profiles/desktop/node_modules/dsh-restart-button` 能访问到本仓库；
> 3. 真的重启过客户端（不是只关窗口）。

## 使用

点击侧边栏底部的「重启 DSH」→ 弹出确认框（提示会中断正在运行的任务）→「立即重启」。
客户端会关闭并自动重新打开；从点击到新窗口出现通常 3–8 秒。

### 键盘

确认框弹出后：

| 按键 | 动作 |
|---|---|
| `Enter`（含小键盘回车） | 立即重启 |
| `空格` | 取消 |

- 两个键都在 window 的捕获阶段截获并 `preventDefault()`，所以不会和页面自己的 Enter / 空格快捷键冲突，
  也不会因为焦点停在「取消」按钮上而误触发它（按钮的原生激活已经被拦掉）。
- 输入法组字中（`isComposing` / `keyCode 229`）不响应；焦点在输入框、文本域、下拉框或可编辑区域里时也不响应。
- 按住不放只算一次（`repeat` 事件被吞掉）；重启进行中两个键都失效。
- 判键依次看 `event.key` → `event.code` → 老式 `event.keyCode`，因此 Windows（`NumpadEnter`、
  `"Spacebar"`）与 macOS 上的行为一致。

## 卸载

1. 删掉 `node_modules/dsh-restart-button` 链接；
2. 从 `package.json` 的 `dependencies` 和 `dsh.profile.bundles` 里删掉 `dsh-restart-button`；
3. 重启 DSH。

## 原理

DSH 桌面端的进程结构是「Electron 主进程 → DSH Host 子进程」，插件运行在 Host 子进程里；
主进程只接受固定几种 IPC 消息，插件**无法**请求它执行 `app.quit()`。
所以按钮走的是外部重启：

1. 页面 `POST /dsh-restart/restart`（仅回环地址、仅同源，可选委托宿主 `connection` 鉴权栅栏）；
2. Host 插件派生一个 detached 的 Node 小助手（同一个 Electron 可执行文件 + `ELECTRON_RUN_AS_NODE`，
   跨平台，不依赖 PowerShell/Shell）；
3. 助手等 HTTP 响应回完 → 结束 Electron 主进程 → 等 Host 自己走完「父进程断开」的清理并退出
   → 再以干净的环境（去掉 `ELECTRON_RUN_AS_NODE`）启动同一个可执行文件。

客户端每次启动都会重新加载 profile，所以按一次按钮就等价于「完全重启」。

## 已知限制

- **会中断正在进行的任务**：这是重启的本意，确认框已经写明；提交前请自行保存工作。
- 走的是「结束主进程」而不是优雅退出：因为 DSH 没有给插件留出请求退出的通道。
  若主进程 12 秒内没有退出，助手会补一次 `SIGKILL` 再拉起。
- `dsh web` / `dsh` 命令行版无法自动重启（无法确定如何重新拉起你的进程），按钮会给出提示。
- 依赖 DSH 的内部行为（`sidebar.footer.action` 插槽、`dsh.client` 打包格式、桌面端进程父子关系），
  DSH 大版本升级后可能需要适配。

## 开发

```bash
npm test        # 依次跑 tests/client、tests/host、tests/relaunch 三个测试
```

测试不需要启动 DSH：客户端半区用假模块表 + 假 React 渲染，并把键盘映射（Enter/空格的各平台写法、
输入法、输入框、长按重复）与 window 绑定/解绑单独驱动一遍；宿主半区直接驱动路由，
重启助手用两个替身进程做端到端模拟（约 2 秒）。

改完仓库里的文件后，因为安装方式是 `link:`，刷新页面 + 重启一次即生效。

## License

MIT
