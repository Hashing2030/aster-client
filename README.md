# Aster

Aster 是一个独立的本机桌面 AI 客户端：自有 Electron 界面、自有会话与密钥存储，只需要一个 OhMyGPT 密钥。默认聊天直接走 DeepSeek、Claude、Gemini 三家原生协议；另提供可选的 **Agent · DSH** 模式，在隔离环境里使用无界面的 DSH 运行时、记忆插件、工具和归档收据。

> 当前状态：macOS arm64 上可运行、可打包的本机原型。源码在 [Hashing2030/aster-client](https://github.com/Hashing2030/aster-client)。安装包**没有 Developer ID 正式签名、未公证**（本机构建会自动做 ad-hoc 签名），Finder 双击路径尚未完整验证，不应视为正式发行版。

![Aster 迎宾页](docs/screenshots/welcome.png)

## 主要特性

- **自己的界面**：暖暗色单窗口、可收起侧栏、Pinned/Recents、搜索、设置、时间轮换问候语、居中模型选择器。
- **三家原生直连**：DeepSeek、Claude、Gemini 各自实现请求协议、流式解析、思考过程和缓存计数，不把一家协议套到另一家上。
- **真的能看思考过程**：DeepSeek `reasoning_content`、Claude thinking 块与签名、Gemini thought summary 分开显示，并在下一轮原样回放。
- **可选 Agent（DSH）模式**：隔离 `DSH_HOME`、本地 npm 依赖、无需安装 DSH Desktop、无需系统 Node；工具调用、归档查看、记忆与重启续聊可用。
- **关键的上下文安全措施**：会话冻结模型；已提交历史不改写；长工具结果先无损归档再进入上下文；归档自动清理。
- **AI 可读可操作的界面**：语义 DOM、稳定 `data-ai-id`、`window.__ASTER_UI__`。
- **可选 DeepSeek 辅助规划**：只生成本轮结构化计划，不读取历史、不改写热前缀。

## 快速开始

### 使用本机打包产物

```bash
npm install
npm run dist
```

产物：

- `dist/mac-arm64/Aster.app`（约 940MB）
- `dist/Aster-0.1.0-arm64.dmg`（约 304MB）

macOS 上已验证可直接运行应用二进制，包括从只读挂载的 DMG 启动。**未完成** Developer ID 签名、公证、Finder 双击和实际拖入 `/Applications` 后的 GUI 启动验证。`dist/` 不提交到仓库。

首次打开后在设置页输入 OhMyGPT 密钥并点“验证并保存”。密钥用 Electron `safeStorage` 加密保存在独立的 `credentials.bin`，不写入 `settings.json`，也不会回传给页面；重启后从系统密钥链读取。

### 从源码运行

```bash
npm install
npm start
```

开发/测试可用环境变量：

| 变量 | 用途 |
|---|---|
| `ASTER_API_KEY` | 临时覆盖密钥来源，仅用于本地验证 |
| `ASTER_USER_DATA=/path` | 使用隔离的用户数据目录 |
| `ASTER_DSH_BIN` | 指定外部 DSH CLI（默认使用项目内 npm 依赖） |
| `ASTER_NODE_BIN` | 指定运行 DSH 的 Node；Electron 44.11.5 下默认用自带 Node |

不要把密钥写入项目文件或提交到仓库。

## 界面

- 迎宾页：随时间变化的短问候 + 本地显示名，圆角输入框，输入框下方是工作目录、模式和模型选择。
- 侧栏：新对话、搜索、置顶/最近分组、账户入口；窗口左上角保留 macOS 交通灯，以及侧栏收起、前进/后退。
- 模型选择器：默认三款推荐（DeepSeek / Claude / Gemini 各一款），搜索或按厂商浏览全部；不铺原始模型 ID。
- 助手消息：顶部是默认展开的“思考过程”，下面是正文；流式期间真实增长，完成后按 Markdown 排版。

| 模型选择 | 思考过程 | 缓存命中 |
|---|---|---|
| ![模型选择](docs/screenshots/model-picker.png) | ![思考过程](docs/screenshots/thinking.png) | ![缓存命中](docs/screenshots/cache-hit.png) |

## 普通对话：三家原生协议与缓存

| 厂商 | 协议与上游 | 缓存策略 |
|---|---|---|
| DeepSeek | `/v1/chat/completions`，`deepseek:` 前缀固定官方上游 | 不伪造手动断点，依靠自动磁盘前缀缓存，原样回放历史，读取 `prompt_cache_hit_tokens` |
| Claude | `/v1/messages`（Anthropic Messages），`anthropic:` 前缀固定官方上游 | 持久历史**不存** `cache_control`；每次请求只在最新用户块临时加**一个** `ephemeral` 断点，读取 `cache_read_input_tokens` |
| Gemini | 原生 `generateContent`，`google:` 前缀固定官方上游 | 保持 `systemInstruction`/`contents`/`generationConfig` 稳定，隐式缓存，读取 `cachedContentTokenCount`；2.5 Flash-Lite 使用 thinking budget 1024 |

模型目录启动时刷新，只保留三家、原生协议、可固定到真实厂商上游且可文本聊天的模型；网络失败回退到缓存。会话创建后模型、后端、思考档位等冻结，换模型需要新对话。

### 已验证的缓存行为

- **DeepSeek 长文本**：在 Aster 内发送约 9,500 token 文本，首轮 358 Credits；下一轮只追加一句，缓存读取 9,344 / 输入 9,512（98%），扣费 16 Credits。
- **Claude 多轮**：修正断点累计问题后，真实接口连续 6 轮约 10,000 token；每次请求只有 1 个 `cache_control`、持久历史 0 个，后续 5 轮持续命中缓存。
- **Gemini**：触发隐式缓存时按 `cachedContentTokenCount` 显示；短对话或网关路由不保证命中。
- 缓存是 best-effort，不是永久保证；界面用“本轮未命中缓存 / 已写入缓存 / 读取百分比”如实显示。

### 流式与思考过程

- **DeepSeek**：SSE 解析 `reasoning_content` 和正文，thinking 使用 `reasoning_effort: low`；`reasoning_content` 保存在原生历史中用于续轮。
- **Claude Haiku 4.5**：`thinking: {type:"enabled", budget_tokens:1024}`；SSE 重建 thinking 块及 `signature_delta` 签名，签名原样持久化并回放，仍只使用一个缓存断点。
- **Gemini 2.5 Flash-Lite**：SSE 分离 `thought:true` 与正文，启用 `thinkingBudget:1024, includeThoughts:true`。其他 Gemini 模型目前走非流式，但仍展示返回的 thought parts。
- 不伪造未返回的思考内容。

## Agent · DSH 模式（实验）

输入框下方的模式按钮按 **普通对话 → Agent · DSH → Agent + 辅助** 循环，仅新对话可切换。同一会话后端创建后锁定，不会原生直连和 DSH 双轨运行。

### 运行时与隔离

- 使用项目自己的 `@deepseek-ai/dsh@0.3.0-rc.1`；Electron devDependency 固定为 DSH 指纹白名单支持的 **44.11.5**，由 Electron 自带 Node 启动本地 DSH。
- 首次使用会在 Aster 的 `userData/dsh-home` 自动创建隔离 sdk profile，不需要已安装 DSH Desktop、外部 CLI、pnpm 或系统 Node。
- 不读取 `~/.dsh` 的会话、记忆、profile 或密钥。
- 已实测首次自动搭建、多轮续聊、退出重启后 `session/resume` 续聊；DSH usage 中未缓存输入与缓存读写已正确归一。

### 插件与工具

- `vendor/dsh-memoir`（Apache-2.0）做了最小适配：移除必需的 `webServer` 注入，仅在存在时用 `ctx.get('webServer')` 注册控制面板；sdk profile 下真实激活，生成隔离记忆快照，注入 `memoir_read/record/update`。
- `vendor/dsh-cache-safe-tool-result`（MIT）负责在大工具结果**首次进入上下文前**截断，并改为**无损归档**：原始内容写入隔离 `dsh-home/tool-results/<time>-<callId>.json`（0600），截断文本尾部附归档路径；归档失败则放弃截断。
- 工具行显示“执行中… / 已完成 · 字符数”；有归档时可点“查看归档”，经受限 IPC 只读取私有 `tool-results/*.json`，在消息内展开完整内容（最多 200000 字符），再次点击收起。
- 每轮 DSH 成功提交后自动清理私有归档：保留最新最多 100 个，删除超过 7 天的文件。
- 默认**只注入 9 个核心工具**：`read, read_image, write, edit, apply_patch, bash, memoir_read, memoir_record, memoir_update`。请求头由约 34 个工具 / 35KB 降到 9 个 / 9.5KB。当前工具集很小，没有启用工具总管。
- `compaction-basic.auto=false`，不自动压缩历史；未实现尾部蒸馏驱动的受控压缩/新缓存纪元。

### 模型路由

- Agent 模式保留与普通模式一致的全部 DeepSeek / Claude / Gemini 文本模型选择，**不再限制为三个模型**；会话内仍冻结模型。
- provisioning 按模型目录动态生成三家 pi-ai 路由（`aster-deepseek` / `aster-anthropic` / `aster-google`）；目录变化会重写 home patch。上次验证时 31 个模型全部生成路由。
- 三个推荐模型已经逐一验证：DeepSeek V4.1 Flash、Claude Haiku 4.5（真实 UI 缓存读取 92%）、Gemini 2.5 Flash-Lite。
- 另外无界面实际调用未验证的 Gemini 3.1 Flash-Lite 也返回 `OK`。其余非推荐模型在选择器中标记 **“DSH 未验证”**，可尝试，调用失败会显示错误。
- Agent 正文目前完成后显示，不是 token 级流式；也没有 OhMyGPT 精确 Credits。

| Agent 对话 | 工具调用轨迹 | 归档展开 |
|---|---|---|
| ![Agent 模式](docs/screenshots/agent-mode.png) | ![工具轨迹](docs/screenshots/agent-tools.png) | ![归档展开](docs/screenshots/archive-open.png) |

### DeepSeek 辅助规划（默认关闭）

- 每轮只把静态规划指令、**本轮用户请求**和工具白名单发给 DeepSeek V4.1 Flash，不携带已有对话历史。
- 只接受严格 JSON：`taskType / selectedTools / approach / tailDistill`；校验任务类型、工具白名单、去重和长度。
- 计划只追加到**本轮用户消息末尾**，标注“仅供参考、不是用户原话”，不改写 system 或旧历史字节；失败不阻断主 Agent。
- 计划保存到 assistant `meta.helperPlan` 并在顶部可折叠展示（[helper-mode.png](docs/screenshots/helper-mode.png)）。
- `approach / tailDistill` 目前仅注入和展示；**确定性执行编译器未实现**。按用户要求，暂不把尾部蒸馏接入压缩或新缓存纪元。

## AI 可读可改的界面

渲染进程没有 Node 权限；页面是语义 DOM，关键节点有稳定 `data-ai-id`、ARIA 角色和状态。

```js
window.__ASTER_UI__.getTree()                  // 当前语义层级
window.__ASTER_UI__.getState()                 // view / model / busy / menus 等
await window.__ASTER_UI__.invoke("newChat")
await window.__ASTER_UI__.invoke("selectModel", { key: "anthropic/claude-haiku-4-5" })
await window.__ASTER_UI__.invoke("sendMessage", { text: "你好" })
window.__ASTER_UI__.subscribe((state) => {})    // 状态变化通知
```

支持动作包括 `newChat`、`openConversation`、`toggleSidebar`、`openSettings`、`closeSettings`、`openModelPicker`、`closeModelPicker`、`browseModels`、`selectModel`、`setInput`、`sendMessage`、`pinConversation`、`setSearch`、`refreshModels`、`chooseWorkspace`、`setDisplayName`。目前通过 DevTools、下面的命令行桥接或测试脚本访问，尚未暴露成模型可调用的桌面工具。

### 命令行读取与操作

Aster 主进程在私有 userData 下创建一个仅当前用户可读写的 Unix socket（`ui-control.sock`，0600，不监听 TCP）。应用运行时，终端可以直接读取语义树/状态或执行动作，输出 JSON：

```bash
npm run ui:tree
npm run ui:state
npm run ui:invoke -- newChat
npm run ui:invoke -- selectModel '{"key":"anthropic/claude-haiku-4-5"}'
```

- 默认 socket：`~/Library/Application Support/Aster/ui-control.sock`（macOS）。
- 使用隔离数据目录时设置 `ASTER_USER_DATA=/path`；自定义 socket 用 `ASTER_UI_SOCKET=/path` 或 `--socket /path`（放在子命令前）。
- `invoke` 与页面里 `window.__ASTER_UI__.invoke(action, args)` 走同一套人工逻辑，不会直接改 DOM。
- 若提示找不到控制通道，确认 Aster 正在运行且是包含 `src/main/uiControl.js` 的版本；旧进程需要重启/更新到新构建。

## 数据与隐私

正式数据位于 Aster 自己的 userData（macOS 通常为 `~/Library/Application Support/Aster`，以设置页显示为准）：

```text
settings.json        普通设置，不含密钥
credentials.bin      safeStorage 加密的密钥（0600）
models-cache.json    模型目录缓存
conversations.json   会话与原生回放状态
dsh-home/            Agent 模式的隔离 DSH_HOME（记忆、工具归档、会话）
```

密钥录入 UI 已实测：不设置环境变量启动打包应用，经设置页保存后 `credentials.bin` 为 0600，`settings.json` 无明文；完全退出重启后 `keySource: "keychain"`、`hasKey: true`、模型 31 个。密钥曾出现在聊天/日志中请立即在 OhMyGPT 控制台轮换。不要提交任何 `.key`、`.env` 或 `credentials.bin`；仓库已忽略这些路径。

## 测试与验证

```bash
npm test
```

当前 **18 项测试全部通过**：

- 模型目录过滤与固定上游；
- 三家 adapter 请求字段、历史回放与缓存字段；
- 三家 SSE 流式解析、Claude thinking 签名重建；
- settings 加密/公开视图不泄密、会话原子提交与隔离存储；
- DeepSeek 辅助计划校验与本轮追加；
- 归档清理保留策略；
- DSH 动态路由覆盖三家目录模型与 fallback；
- 私有 UI 控制 socket 与 `ui:tree/ui:state/ui:invoke` CLI 的读写/调用桥接。

另外做过真实请求验证：三家流式与续轮、DeepSeek 客户端长文缓存命中、Claude 多轮单断点、最终打包 DMG 的 Agent 对话、归档展开 19,441 字符、Claude/Gemini DSH 路由。界面截图见 [docs/screenshots](docs/screenshots)。完整文档导航见 [docs/README.md](docs/README.md)，验证细节（含失败与边界）见 [DSH 集成记录](docs/research/2027-01-02-dsh-integration.md)。

**注意：**加入全量模型动态路由与“DSH 未验证”标注后，最终源代码已通过无窗口单元测试、无界面 Gemini 3.1 Flash-Lite 调用测试并重建 DMG（asar 确认包含新代码）；完整模型选择器的可见 UI 复测尚未进行。

## 打包说明

- `npm run pack` → `dist/mac-arm64/Aster.app`；`npm run dist` → `.dmg` + blockmap。
- 自定义暖暗星标图标在 `build/icon.icns`、`build/icon.png`。
- `build.asarUnpack` 为 `node_modules/**`：DSH 子进程从 `app.asar.unpacked` 运行，需要真实文件系统上的**全部**依赖与原生模块。
- `vendor` 通过 `extraResources` 放到 `Contents/Resources/vendor`；打包时 `main` 以 `process.resourcesPath` 作为 provisioning root。
- 19 个 peer/间接 DSH 包显式固定在 `dependencies`，否则 electron-builder 只收集部分依赖，打包后的 Agent 会 `ERR_MODULE_NOT_FOUND`。
- `build/afterPack.cjs` 在每次打包后自动执行 ad-hoc `codesign --force --deep --sign -`（已实测 `Signature=adhoc`）；这是本地完整性签名，不是 Developer ID，不能替代正式签名/公证。本机没有有效 Developer ID 身份（`security find-identity` 为 0），无法正式签名/公证。最新构建已替换到 `/Applications/Aster.app` 并可直接运行二进制启动（`codesign --verify --deep --strict` 通过）；但 `open -g`/LaunchServices 的后台启动仍未得到稳定驻留证据，Finder 双击路径继续标为未完整验证。

## 已知限制

- 无 Developer ID 正式签名、未公证（本机自动 ad-hoc 签名）；最新构建的 Finder 双击/LaunchServices 独立启动尚未完整验证；Windows/Linux 未验证。
- Agent 正文不是 token 级流式；无精确 Credits；工具归档界面最多预览 200000 字符。
- 非推荐 DSH 模型只标“未验证”，目前只额外实测了 Gemini 3.1 Flash-Lite；其他模型的工具调用/思考/缓存行为未逐个验证。
- DeepSeek 辅助规划没有确定性编译器闭环；尾部蒸馏接入压缩/新缓存纪元按用户要求未做。
- 普通模式三家都支持，DeepSeek 直接模式支持可选 thinking；UI 尚无单独思考开关。
- 历史记录、缓存和目录缓存的跨版本迁移未做；未做自动更新。

## 项目结构

```text
src/main/              Electron 主进程：窗口、IPC、设置、会话、provider、辅助规划
src/main/providers/    模型目录与 DeepSeek / Claude / Gemini 原生适配器
src/main/dsh/          DshRuntime、隔离 provisioning、动态路由、归档清理
src/preload.cjs        最小 contextBridge API
src/renderer/          自有 HTML/CSS/JS 界面、Markdown 安全渲染、__ASTER_UI__
vendor/                打补丁的 dsh-memoir 与 cache-safe-tool-result 源码
tests/                 Node 单元测试（provider、SSE、settings、archives、helper、provision）
docs/                  验证记录与真实截图
build/                 应用图标（图标集不入库）
```

## 许可与来源

Aster 自有源码目前未声明单独的开源许可。`vendor/dsh-memoir` 保留 Apache-2.0 许可证与修改说明；`vendor/dsh-cache-safe-tool-result` 保留 MIT 许可证；`@deepseek-ai/dsh` 及其依赖遵循各自包许可。
