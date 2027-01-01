# Aster（工作名）

独立的本机 AI 客户端。它不是 DSH 页面：自己的 Electron 窗口、自己的会话存储，只向用户要 OhMyGPT 密钥；后台协议只做 DeepSeek、Claude、Gemini 三家原生路线。

> 当前是可运行的第一阶段骨架。**已接通**：独立窗口、密钥/模型目录、三家原生文本聊天、流式输出与“思考过程”展示、各自缓存策略、本地会话、侧栏/搜索/置顶/设置、AI 语义树；以及可选的 **Agent（DSH）实验模式**：隔离 `DSH_HOME`、无界面 SDK 运行时、打补丁的 `dsh-memoir`、发送前截断大结果的 cache-safe、手动压缩、DeepSeek 工具路由。  
> **尚未完成**：Agent 的 token 级流式进度与工具结果详情查看、Claude/Gemini 的 DSH route、签名/公证与安装器、默认图标、keychain 输入 UI 实测，以及辅助规划的确定性编译器闭环。不要把 Agent 模式当成已稳定的完整交付。

![迎宾页](docs/screenshots/welcome.png)

## 运行

```bash
cd "/Users/liuzhaoyang/Documents/untitled folder/aster-client"
npm install
npm start
```

首次启动会打开设置抽屉，把 OhMyGPT 密钥粘贴进去，点“验证并保存”。密钥保存在 Electron 的 `safeStorage` 加密文件里，不写进 `settings.json`，也不会再显示给渲染进程。开发验证时可以用环境变量 `ASTER_API_KEY` 临时提供密钥，用 `ASTER_USER_DATA=/path` 隔离数据目录；不要在正式使用中把密钥写进项目或脚本。

数据位置在应用自己的 userData 目录下（macOS 通常是 `~/Library/Application Support/Aster`，以设置页显示的路径为准）：`settings.json`、加密的 `credentials.bin`、`models-cache.json`、`conversations.json`。不会读取现有 DSH 的 `~/.dsh` 会话、记忆或 profile。

## 界面的当前状态

- 单窗口，暖暗色，无第三方品牌标记；初始问候只保留“夜深了/早上好/上午好/中午好/下午好/晚上好，称呼”的短句，按本地时间每 30 秒检查一次。
- 侧栏展开时包含：新对话、搜索、置顶/最近分组、底部账户入口；窗口左上角保留 macOS 交通灯和紧邻的侧栏收起按钮、后退/前进。收走后仍能展开。
- 迎宾页的问候、圆角输入框、输入框下方的项目/模型选择；发送第一条消息后转入对话，输入框落到底部。每条用户消息都在自己的会话中固定模型、工作目录和原生历史。
- 模型选择是居中的小弹窗：默认只显示三款常用模型（DeepSeek、Claude、Gemini 各一款，带“经济/细致/快速”的描述）；点“全部 31 个模型”或输入搜索后才展开完整目录，可按厂商 tab 浏览。列表只显示友好名称/上下文，不铺原始模型 ID；已滤掉 TTS、图像、音频等非文本聊天模型。
- 助手回复下方的缓存徽标不是统一假设：首轮/短输入显示“本轮未命中缓存”或“已写入缓存”；命中时显示百分比，悬停可看到供应商策略与原始缓存计数。

![常用模型](docs/screenshots/model-picker.png)

## 三家原生协议与缓存

| 厂商 | 入口（模型固定到真实上游） | 当前缓存实现 |
|---|---|---|
| DeepSeek | OpenAI 格式 `/v1/chat/completions`，`deepseek:` 前缀固定到 `deepseek` 上游 | 不发送任何缓存指令；依靠官方自动磁盘前缀缓存，原样回放历史；读取 `prompt_cache_hit_tokens` / miss |
| Claude | Anthropic Messages `/v1/messages`，`anthropic:` 前缀固定到 `anthropic` | 持久历史里**不存** `cache_control`；每次请求只在最新用户块临时附一个 `ephemeral` 断点，避免四断点上限被历史累计撑爆；读取 `cache_read_input_tokens` / `cache_creation_input_tokens` |
| Gemini | `generateContent`，`google:` 前缀固定到 `google` | 不伪造 Claude 断点；保持 `systemInstruction`、`contents`、`generationConfig` 稳定，隐式缓存，按 `cachedContentTokenCount` 显示；2.5 Flash-Lite 关闭付费思考预算 |

**只有模型属于三家、走各自原生协议、可固定到自身上游时才进入模型目录。** 例如 `deepseek/deepseek-v4-flash-0731` 当前只路由 Alibaba，不会冒充成 DeepSeek 自家缓存；目录里的 `deepseek/deepseek-v4.1-flash-1214` 才会出现。模型目录在启动时刷新，网络失败才退回上次缓存。

一次会话在 UI 上切换模型时：当前对话按钮锁定并提示“新对话可切换”；不会在对话中途偷换协议或模型。尚未实现跨厂商/同厂商切换模型的“分支会话”，当前行为是新建对话。

### 已实测的缓存证据

- 2027-01-01 独立 API 探针（长前缀约 1–2.4 万 token）：三家“首次→原样重复→改开头”都能看到缓存写入/读取/失效；详见工作区根目录的验证报告。
- 2027-01-02 在 Aster 里向 DeepSeek 发约 9,500 token 文本：首轮费用 358 Credits，第二轮仅追加一句，`缓存读取 9,344 / 输入 9,512`，费用 16 Credits（显示 98%）。见 [cache-hit.png](docs/screenshots/cache-hit.png)。
- 2027-01-02 修正 Claude 后，直接对真实接口连发 6 轮约 10,000 token 的对话：每次请求只有 1 个 `cache_control`，持久历史 0 个；第 2–6 轮分别读取缓存 10,207 / 10,221 / 10,235 / 10,249 / 10,263，新增写入仅约 14 token，每轮费用约 293 Credits（首轮 3,516）。证明“断点不累计且前一轮仍可命中”。

**边界：** 这只说明前缀缓存按预期工作，不保证永远命中；DeepSeek 原样重复仍可能差几十到几百 token 未命中（best-effort/前缀单元），Gemini 隐式缓存和网关路由也不保证。SSE 流式输出尚未实现，目前一次返回完整回复后渲染；长代理/工具调用与签名 thinking 的网关回传测试已在独立探针里验证过一部分，但产品还没有工具调用界面。

## AI 可读/可改的界面

渲染进程没有 Node 权限，页面是可检查的语义 DOM；所有可识别节点都带稳定 `data-ai-id` 与 ARIA 角色/状态。开发时通过 DevTools Protocol 可执行：

```js
window.__ASTER_UI__.getTree()                  // 当前可见窗口的语义层级
window.__ASTER_UI__.getState()                 // view / model / busy / menus 等状态
await window.__ASTER_UI__.invoke("newChat", {}) // 走与人工点击相同的逻辑
await window.__ASTER_UI__.invoke("selectModel", { key: "anthropic/claude-haiku-4-5" })
await window.__ASTER_UI__.invoke("sendMessage", { text: "你好" })
window.__ASTER_UI__.subscribe((state) => {})    // 变化通知
```

支持动作：`newChat`、`openConversation`、`toggleSidebar`、`openSettings`、`closeSettings`、`openModelPicker`、`closeModelPicker`、`browseModels`、`selectModel`、`setInput`、`sendMessage`、`pinConversation`、`setSearch`、`refreshModels`、`chooseWorkspace`、`setDisplayName`。普通聊天不允许直接改 DOM，因为那只改画面不改持久状态；要改界面外观应改源码，要改运行状态走 `invoke`。AI 通过代码读取/修改的完整桌面 Agent 工具接口尚未注册成模型可调用的工具，目前通过 DevTools/测试脚本访问。

## 流式与思考过程

- 新会话在创建时冻结 `thinkingEnabled=true`；此前创建的旧会话没有这个字段，按 false 继续，不会中途改变思考档位/前缀。
- **DeepSeek**：流式 `reasoning_content` 与正文分开显示；`reasoning_content` 保留在原生 assistant 历史里用于下一轮重放。启用 thinking 时请求 `reasoning_effort: low`。
- **Claude Haiku 4.5**：用 `thinking: {type:"enabled", budget_tokens:1024}`（该模型不支持 adaptive，实测返回 400）；流式重建 `thinking` 块以及 `signature_delta` 签名，再显示 `text`。签名原样持久化并在下一轮回放。缓存断点仍是“仅当前用户块一个 ephemeral”，不写历史。
- **Gemini 2.5 Flash-Lite**：启用 `thinkingBudget:1024, includeThoughts:true`，把 `thought:true` 的 thought summary 与正文分开；仅该测试模型的 SSE 在客户端流式解析，其余 Gemini 模型暂时走可靠的整段返回，但同样启用/展示可返回的 thought parts。
- UI：助手消息顶部是可折叠 `<details>` 的“思考过程”块（默认展开，灰暖色、左侧细线），正文在下面；流式期间显示“正在思考/正在整理回答”，思考文字实时增长，完成后再按 Markdown 排版。DeepSeek 的 `reasoning_content` 是模型原生输出；Claude thinking 是接口返回的思考块/摘要；Gemini 是 thought summary（不是原始隐藏推理）。不伪造没有返回的思考内容。
- 真实客户端验证：三家各用 `2+2等于几？请简短思考后只回答最终答案。` 通过流式跑通，中间状态观察到思考字符增长、最终折叠块可见；每家随后再追问 `3+3`，保存的历史分别含 Claude thinking 块+signature、DeepSeek `reasoning_content`、Gemini thought parts，三家均成功续接并继续思考。截图见 [thinking.png](docs/screenshots/thinking.png)。

## 目录

```text
src/main/             Electron 主进程：窗口、IPC、设置、会话、provider 适配
src/main/providers/   catalog.js / deepseek.js / anthropic.js / gemini.js / usage.js
src/preload.cjs       最小 contextBridge API，不向渲染进程暴露密钥或 Node
src/renderer/         自有 HTML/CSS/JS 界面、Markdown 安全渲染、__ASTER_UI__
tests/                provider 请求形态/缓存字段/存储/加密单元测试
docs/screenshots/     当前真实运行截图
```

## 测试

```bash
npm test
```

当前 11 项单元测试：模型目录过滤与固定上游、三家 adapter 请求字段/历史回放、三家 SSE 流式解析与思考/签名重建、Claude 旧历史断点清理、settings 加密与公开视图不泄密、会话原子提交与隔离存储。界面通过 Electron 实际启动 + DevTools Protocol 读取语义树/真实发送消息验证；没有将截图当成功能证明。

## DSH 无界面接入进展

Aster 的默认聊天仍走自己的原生缓存适配器；输入框下的模式按钮可在新对话切到 **Agent · DSH**（实验）。`@deepseek-ai/dsh@0.3.0-rc.1` 已作为 Aster 自己的 npm dependency 安装，Electron devDependency 已固定为 DSH 指纹白名单支持的 **44.11.5**；首次使用会在 Aster 自己的 `userData/dsh-home` 直接写隔离 sdk profile（无需已安装 DSH CLI、无需 pnpm、无需系统 Node）：profile package.json 指向 `@deepseek-ai/dsh-base`/`dsh-sdk-app`，将本地 vendor 的补丁 `dsh-memoir`（去必需 `webServer`，用 `ctx.get` 可选注册控制面板）与 `dsh-cache-safe-tool-result` 软链进 profile node_modules，直接写 cache-safe 的 profile patch 与 home patch，将 `compaction-basic.auto` 设为 false，只保留 9 个核心工具（`apply_patch, bash, edit, memoir_read, memoir_record, memoir_update, read, read_image, write`），request/header 从约 34 个/35KB 降到 9 个/9.5KB；DeepSeek/Claude/Gemini 的 OhMyGPT pi-ai route 使用 `ASTER_API_KEY` 环境变量（provider 分别为 `aster-deepseek`/`aster-anthropic`/`aster-google`）；provision v5 会按实时模型目录为全部三家文本模型生成 DSH 路由（实测当前目录 31 个：DeepSeek 2、Claude 16、Gemini 13），目录指纹变化会重新写 home patch。本地 `dsh/lib/bin.js` 由 Electron 自带 Node 以 `ELECTRON_RUN_AS_NODE=1` 启动；`ASTER_NODE_BIN`/`ASTER_DSH_BIN` 仍可覆盖。已实测：在 PATH 只有 `/usr/bin:/bin`（没有 node）的全新用户目录下，Electron 44.11.5 自动 provisioning 并通过 Agent 模式真实对话返回 OK，确认子进程是 Electron 内置 Node 运行本地 DSH，无系统 Node 依赖；此前还验证过同进程续聊、退出重启后 `session/resume` 续聊、DSH usage 归一（缓存读取 96%）。Agent 的工具调用事件已接到界面：pending 时实时显示工具名/「执行中…」，完成后显示「已完成 · 字符数」，并随消息保存 `meta.tools`，真实 read 工具调用验证通过（截图 [agent-tools.png](docs/screenshots/agent-tools.png)）。`vendor/dsh-cache-safe-tool-result` 另已增加无损归档：首次截断前把完整原始 content blocks 写入隔离 `dsh-home/tool-results/`（0600），截断文本附归档路径供模型用 `read` 回取，写归档失败则不截断；实测进入上下文 5,315 字符、归档保留完整 19,441 字符且含被裁掉的中间行。Agent 模式现已实测 DeepSeek V4.1 Flash、Claude Haiku 4.5、Gemini 2.5 Flash-Lite 三条 DSH pi-ai 路由：真实 UI 分别返回 OK，Claude 缓存读取 92%，Gemini 本轮未命中缓存；另外通过无界面 DSH 实际调用未验证的 Gemini 3.1 Flash-Lite 也返回 OK。已按用户反馈移除 Agent 模式三模型白名单：模型选择器保留与普通模式一致的全部三家文本模型，标有“DSH 未验证”的非推荐模型可尝试，失败会显示错误；三个常用推荐模型才标为逐一验证，会话内模型仍冻结。动态路由有单元测试，`npm test` 现为 17 项通过。Agent 仍非流式、无精确 Credits；工具行在有归档时显示“查看归档”按钮，经受限 IPC `dsh:readArchive` 只读取私有 `dsh-home/tool-results/*.json`，可在 UI 展开完整归档（最多 200000 字符）并再次点击收起。真实 Agent `read` 工具验证展开 19,441 字符且包含被裁掉的 `Line 0100:`（截图 [archive-open.png](docs/screenshots/archive-open.png)）。归档自动清理：每轮 DSH 成功提交后调用 `pruneToolArchives`，仅处理私有归档目录，保留最新最多 100 个并删除超过 7 天的文件（总测试 14）。同一会话后端创建后锁定，不会与原生直连双轨。详见 [docs/dsh-integration-20270102.md](docs/dsh-integration-20270102.md) 与 [agent-mode.png](docs/screenshots/agent-mode.png)。正式 DMG 已打包并验证；仍未做签名/公证、拖入 Applications 与 Finder 双击验证。

**DeepSeek 辅助规划（实验，默认关闭）**：新对话连续点模式按钮会按「普通对话 → Agent · DSH → Agent + 辅助」循环。启用后每轮先用同一个 OhMyGPT 密钥调用便宜的 DeepSeek V4.1 Flash（静态规划 system + 本轮用户请求 + 固定 9 工具清单，不带历史），要求只输出严格 JSON：`taskType / selectedTools / approach / tailDistill`，并校验工具白名单、去重、截断长度；规划只追加到本轮用户消息末尾（标注“仅供参考、不是用户原话”），不改写 system 或旧历史字节。辅助失败不会阻断主 Agent 回合，会把错误写入 `meta.helperError` 并直接执行；成功计划存入 assistant `meta.helperPlan` 并在消息顶部显示可折叠“DeepSeek 辅助规划（仅本轮）”。真实 UI 实测一轮：任务 `answer`、不调用工具、Agent 正文 `OK`，截图 [helper-mode.png](docs/screenshots/helper-mode.png)；单元测试总数为 13。目前辅助返回的 `approach/tailDistill` 只注入上下文并展示，尚未接入“确定性编译器执行结构化计划”的完整闭环，因此不要把这项能力说成已完成。

## 打包进展（未签名开发包）

已用 `electron-builder 26.0.12` 产出未签名的 arm64 `.app`：`dist/mac-arm64/Aster.app`（约 940MB，appId `com.aster.client`，版本 0.1.0）和 `.dmg`：`dist/Aster-0.1.0-arm64.dmg`（约 304MB），并生成 blockmap。自有暖暗星标图标由 workspace Pillow 生成（`build/icon.png`、`build/icon.icns`，经视觉检查）；最终构建日志不再有默认图标警告，DMG 内 `Contents/Resources/icon.icns` 存在。`package.json` 的 `build.asarUnpack` 为 `node_modules/**`：首次打包只解包 `@deepseek-ai/**` 时，打包后的 DSH 子进程因找不到普通 `node_modules/node-addon-require-builtin` 退出；把所有依赖解包后解决。之后从只读挂载的 DMG 运行仍缺 `@deepseek-ai/cordis-plugin-group` 等 19 个 peer/间接 DSH 包（electron-builder 没有收集这些 peer-only 包）；已将这 19 个包显式钉为 `dependencies` 并重建，最终 packaged `@deepseek-ai` 包数从 371 回到 390。`vendor` 通过 `extraResources` 放到 `Contents/Resources/vendor`，`main.js` 在 packaged 时以此作为 provisioning root。**最终 DMG 已实测**：`hdiutil attach -readonly` 挂载后直接从 `/tmp/aster-dmg-mount/Aster.app/Contents/MacOS/Aster` 启动，PATH=/usr/bin:/bin（无系统 node）、全新 `ASTER_USER_DATA=/tmp/aster-dmg-ui2`，自动 provisioning 成功，Agent 模式发送“只回复 OK”最终返回 OK、lastError null；`ps` 确认 DSH 子进程为 DMG 内的 Aster 二进制运行 unpacked 本地 DSH。**安装/签名验收**：已将最终 `Aster.app` 复制到 `/Applications/Aster.app`（未覆盖已有应用），并对该测试副本做 ad-hoc 签名（`codesign --force --deep --sign -`，不是开发者签名、不能公证）；以 `env -i HOME=… USER=… PATH=/usr/bin:/bin /Applications/Aster.app/Contents/MacOS/Aster --remote-debugging-port=9333` 启动成功并监听。`security find-identity -v -p codesigning` 显示 0 个有效身份，无法做真实签名/公证。通过 `open -n`/LaunchServices（绝对路径、`/Applications` 路径、注入 env）打开时命令 exit0 但日志显示 appDeath、未保持运行，Finder 双击路径仍未通过；直接二进制启动和只读 DMG 内二进制启动是已验证方式。最新重建的最终 DMG 已再次从只读卷以无系统 Node、全新 `ASTER_USER_DATA=/tmp/aster-dmg-final3` 验证：Agent `read` 工具行出现“查看归档”，点击展开 19,441 字符且含被截断的 `Line 0100:`，归档文件以 0600 位于该隔离 home 的 `tool-results/`；说明归档查看/自动清理已包含在最终 DMG。最新重建的最终 DMG 还包含三条 DSH Agent 路由；在只读挂载卷、无系统 Node、全新 `/tmp/aster-dmg-routes` 下切换 Claude Haiku 4.5 发送“只回复 OK”成功，显示 `OK / Claude Haiku 4.5 / 缓存读取 92%`，`lastError` 为空。`dist/` 是可重建的本地未签名开发产物，不应作为已签名正式发行版。

## 接下来的工作（按长期需求清单）

1. 用 `@deepseek-ai/dsh` 无界面 SDK/stdio 启动独立进程与独立 `DSH_HOME`，不启动 DSH Desktop；核验它能在 Aster 进程中托管。
2. 在隔离 profile 里核验 `dsh-memoir`、`dsh-cache-safe-tool-result`、DSH 内建压缩的兼容性；按设计接入设置 drawer 的上下文开关，完成记忆/清理/压缩的真实会话测试。
3. 工具面：只给少量固定核心工具，工具总管按大型工具库按需启用；保留调用历史只追加和工具结果入口收据化。
4. DeepSeek 辅助第二模式：结构化计划（任务档位/工具选择/参考内容分类/尾部蒸馏），确定性编译器执行；不能逐轮改已缓存前缀。
5. 分支/换模型的新纪元逻辑、完整键输入与 keychain 实测、安装包与运行验收（卸载/退出 DSH Desktop 后仍可独立运行）；Gemini 非 Flash-Lite 模型的 SSE 支持；思考开关 UI 与成本提示。

## 密钥录入与直连模式验收

- 打包后的 Electron 44.11.5 应用已补测普通对话直连：全新用户目录、`ASTER_API_KEY` 环境变量、DeepSeek 模型，发送“2+2…”实际返回可折叠思考过程 + 正文 `4`、本轮未命中缓存、9 Credits，说明 downgrade 未破坏直连流式/思考路径。
- 密钥录入 UI 已实测：以**不设置 `ASTER_API_KEY`** 的打包应用启动全新 `/tmp/aster-key-ui`，打开设置页，通过密码输入框录入测试密钥并点“验证并保存”；状态变为“已保存密钥 · 31 个可用模型”，`settings.json` 只有普通设置字段且不含明文密钥，凭据保存为独立 `credentials.bin`（0600，67 字节）。退出后用相同用户目录、仍不设置环境变量重启，`window.aster.bootstrap()` 报告 `keySource: "keychain"`、`hasKey:true`、模型 31 个。macOS safeStorage/Keychain 解密路径通过；更高版本的签名应用跨版本/跨机器 keychain 迁移未验证。

## 安全与验证提醒

- 测试密钥曾出现在聊天里，**应立即在 OhMyGPT 控制台作废并换新**。项目与仓库不包含该密钥；临时验证文件在 `/tmp/omg-validation.key` 等目录，删除前需用户确认。
- 不要把本机测试数据目录 `/tmp/aster-smoke-userdata` 当成正式数据；正式客户端首次运行会在自己的 userData 目录创建空会话库。
- 目前只是本机可运行源码，不是已签名分发版；`npm start` 的 Windows/Linux 未验证，主要目标是 macOS。
