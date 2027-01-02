# DSH 无界面运行时接入验证（2027-01-02）

范围：只在 `/tmp/aster-dsh-home2` 的隔离 `DSH_HOME` 与 `/tmp/aster-dsh-work` 测试工作目录中验证；未使用或修改现有 Desktop profile，未把 DSH 接进 Aster UI 之前没有向现有会话写入任何东西。测试全程使用便宜的 DeepSeek V4.1 Flash 通过 OhMyGPT。

## 1. 已验证

- 已安装 CLI：`/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh`，`--version` = `0.3.0-rc.1`。
- 新 `DSH_HOME` 下 `dsh --profile sdk` 可直接以换行分隔 JSON-RPC 2.0 启动，无 GUI、无 Web server；`initialize` 返回 `deepseek-harness-sdk-runtime`，`shutdown` 后 JSON 响应后 exit 0，stdout 无杂音。
- `--dump-config` 显示 SDK base 组合自带：`llm-pi-ai`、`compaction-basic`、`command-compact`、`tool-result-pruner`。通过 profile patch 将 `compaction-basic.config.auto` 设为 `false`（手动压缩），dump config 已确认 `auto: false`。
- 修正后的 `dsh-memoir 0.10.0` 在隔离 sdk profile 中成功激活：启动 stderr 无 pending/warning，并在 `DSH_HOME/dsh-memoir.json.snapshots/...` 生成会话冻结快照；session 的 `request/header` 中真实出现 `memoir_read`、`memoir_record`、`memoir_update` 工具与 Hot Memory 注入。
- `dsh-cache-safe-tool-result 1.0.0` 已通过其 `tools/install-preset.mjs --profile sdk` 接线；session 中实测一次 `read(large.txt, limit=200)` 的原始输出大于 9000 字符阈值后，进入会话事件前的工具结果变为约 5,159 字符，头/尾保留、中间标记 `[... tool result middle pruned ...]`。这是有界截断，不是无损 receipt 归档。更早的默认 `read` 只返回 20 行（约 4.8KB）与 `bash print('X'*20000)` 返回约 5.2KB，均低于/被前置工具自身限制，未触发本插件阈值。
- 通过 profile patch 为 `llm-pi-ai` 增加 `aster-deepseek` 路由后，用真实 OhMyGPT 密钥完成了一次 DSH `initialize → session/query → session.wait`：provider `aster-deepseek`、model `deepseek:deepseek/deepseek-v4.1-flash-1214`，实际收到 `assistant/message`（含 `reasoning` + `text: "OK"`）与 `turn/end completed`，并在 `DSH_HOME/sessions/.../session.v4.jsonl.zstd` 持久化。说明 DSH 自己的 agent loop 已能通过 pi-ai route 调用 OhMyGPT DeepSeek。
- 已实现客户端自己的 `src/main/dsh/runtime.js`（DshRuntime）：单子进程、NDJSON JSON-RPC 请求/通知、pending map、超时、stderr、shutdown。实际用该模块对隔离 home 完成 `start → initialize → session/query → session/wait → stop`，收到 `assistant/message` 最终 text `OK`，进程正常退出。
- 已通过 profile/home patch 裁剪工具行：禁用 plugin_manager、jobs、goal、schedule、web、cordis_inspect、todo、ask-user、present、skill、workflow、fs-search、subagent/agent-team/workflow 相关、document/workspace-dependencies/office、creation/plugin recommendations 等；保留 `tool-fs`、`tool-bash`、`memoir`。实测下一轮 session 的 `request/header.tools` 从 **34 个 / 34,943 字符**降到 **9 个 / 9,492 字符**：`apply_patch, bash, edit, memoir_read, memoir_record, memoir_update, read, read_image, write`。boot stderr 无警告；之后还发现并禁用了 `workflow-ptc`、`creation-recommendations`、`plugin-recommendations` 的 pending 警告，最终 initialize/shutdown stderr 为空。
- 自动 provisioning 已实现并实测：`src/main/dsh/provision.js` 会在 Aster 自己的 `userData/dsh-home` 初始化 sdk profile、安装本地 vendor 插件、运行 cache-safe 接线、写 home patch（手动压缩、9 工具、DeepSeek route）。用全新 `/tmp/aster-dsh-ui-test` 在 Aster 内首次切到 Agent 模式时自动搭建成功；其后再由 `main.js` 启动隔离 DshRuntime，实际完成第一轮 DSH 对话并写入会话 `backend:'dsh'`。
- Agent 模式已接入 Electron UI：输入框下新增模式按钮（普通对话 / Agent · DSH）；新对话可选择，之后后端锁定、同会话不会同时走原生 sendNative 和 DSH；Agent 模式目前只允许 DeepSeek V4.1 Flash，自动选中并限制切换其他模型。实测第一轮、同进程续聊、退出重启后继续同一 DSH session 均成功（需要先发 `session/resume`，否则 DSH 报 session already exists）。DSH usage 的 `inputTokens` 是未缓存输入，需要与 `cacheReadTokens/cacheWriteTokens` 相加才是总输入；修复后实测一个 DSH 回合显示“输入 3,749 / 输出 2 / 缓存读取 3,584”，缓存读取 96%。截图 docs/screenshots/agent-mode.png。
- DeepSeek 辅助规划第二模式（默认关闭）已可选接入 Agent：`src/main/helper.js` 用 OhMyGPT `/v1/chat/completions`、DeepSeek V4.1 Flash、静态规划 system + 仅本轮用户文本 + 9 工具白名单，thinking disabled，要求严格 JSON `{taskType,selectedTools(≤3、去重、白名单),approach,tailDistill}`；解析容忍代码围栏但校验 schema。失败不阻断主 Agent；成功时 `helperText()` 把计划附在当前用户消息末尾并注明非用户原话，旧历史/system 不改。`meta.helperPlan/helperError` 持久化并在消息顶部渲染折叠“DeepSeek 辅助规划（仅本轮）”。模式按钮按 普通→Agent→Agent+辅助 循环；新会话 draft 冻结 helperEnabled。真实 UI 验证一轮 answer 计划与正文 OK，截图 `docs/screenshots/helper-mode.png`，helper 单元测试 2 项（总 13）。尚未实现确定性编译器执行计划、尾部蒸馏写入压缩纪元；当前仅规划注入/展示，不能宣称完整闭环。

## 2. 为让插件适配 sdk 做的本地修改

- `vendor/dsh-memoir` 从 0.10.0 复制，保留 Apache-2.0；修改 `lib/index.js` 两处：
  1. `inject` 数组移除必需的 `webServer`（只保留 tools/systemPrompt/sessionProjections）；
  2. 用 `ctx.get('webServer')` 读取可选服务，存在才注册浏览器控制面板路由，不存在则跳过。只影响 Web 面板，不影响记忆工具/Hot Memory。
- `vendor/dsh-cache-safe-tool-result` 从现有安装复制，MIT；保留原安装脚本接线，另在 `src/index.js` 增加无损归档：截断前把原始 content blocks 写到 `$DSH_HOME/tool-results/`，截断文本尾部附归档路径；写归档失败时放弃截断。其余 guarded-pruner 逻辑未改。
- `compaction-basic.auto=false`、工具禁用、pi-ai route 由 `provision.js` 自动写入 Aster 私有 `dsh-home/cordis.patch.yml`；DeepSeek 密钥只通过子进程环境 `ASTER_API_KEY` 传入，不写入配置。

## 3. 已暴露、尚未解决的问题

1. **Aster Agent 模式已接 DSH（实验）**：默认仍是普通对话原生直连；Agent 模式只验证了 DeepSeek route 与非流式正文/思考事件。工具调用已接入 UI：pending 期间通过 `chat:delta type:'tool'` 实时显示工具名/执行状态，完成后显示结果字符数并持久化到 assistant `meta.tools`，真实 `read` 调用验证通过（截图 `docs/screenshots/agent-tools.png`）；尚未提供工具结果详情展开和 token 级流式显示，也未做 Claude/Gemini 的 DSH route。生产分发还依赖已安装 DSH CLI（`ASTER_DSH_BIN` 可覆盖），尚未改成自带 npm 依赖。
2. **工具面较原版已裁但仍有可优化空间**：默认 sdk profile 的 34 个工具已裁到 9 个核心/记忆工具（见上）；request/header 从 ~35KB 降到 ~9.5KB。是否还需进一步去掉 `read_image`、是否对更多工具库启用工具总管，仍待评估。
3. **缓存策略不一致**：DSH 的 pi-ai 路线会按 pi-ai 自己的 cache_control 布局发请求（Anthropic 可能标多个块；Gemini 隐式；DeepSeek 自动）；这与 Aster 直接聊天已经实测的“Claude 仅当前 user 单断点”不完全相同。另外 DSH 的 system prompt/工具/skills 比直达聊天大很多。**直接聊天继续走 Aster sendNative 作为默认模式；DSH 先作为可选的 agent/工具/插件模式**，同一会话不可双轨。若要 DSH 模式也精确复用同一缓存/成本策略，需要自定义 DSH LlmAdapter 或薄网关，尚未做。
4. **cache-safe 已改为无损收据归档（模型可回取）**：在 `vendor/dsh-cache-safe-tool-result/src/index.js` 的 first-pass 截断前，将完整原始 content blocks 写入 `$DSH_HOME/tool-results/<时间>-<callId>.json`（0600），在截断后文本尾部追加归档路径与“用 read 工具回读”的提示；归档写失败则不截断。真实 `read(large.txt, limit=200)` 验证：进入上下文的工具文本 5,315 字符，含归档路径；归档 JSON 保留完整 19,441 字符、含中间 `Line 0100:`，证明中间内容可回取、不是只截头尾。UI 尚不能直接展开归档，但模型可通过 read 回读；这是本地插件补丁，不是上游原功能。
5. **成本无法精确显示**：DSH `assistant/message` 没有 OhMyGPT X-Cost-Credits（流式 SSE 的 cost 在注释里），目前只能显示 token / 原插件 usage；DSH 模式费用统计待设计。
6. 其它未验证：approval/ask 应答、runtime 中途取消、打包 asar/native、所有 Gemini/Claude 模型的 DSH route、工具总管与记忆召回在真实任务里的有效性。同进程重启后 resume 已验证，但崩溃后恢复尚未验证。
7. provisioning 已不再依赖已安装 CLI/pnpm/系统 Node：`@deepseek-ai/dsh@0.3.0-rc.1` 安装为 Aster 自己的 npm dependency（node_modules 约 1.0GB），Electron devDependency 固定为 DSH 指纹白名单支持的 **44.11.5**；`provision.js` 直接写 `profiles/sdk/package.json`、软链 vendor `dsh-memoir`/`dsh-cache-safe-tool-result`、写 cache-safe profile patch 与 home patch，再由本地 `@deepseek-ai/dsh/lib/bin.js --profile sdk --dump-config` 验证。实测：在 PATH 只有 `/usr/bin:/bin`（无 node）的环境中，启动 Electron 44.11.5 全新 `ASTER_USER_DATA=/tmp/aster-e44-ui`，自动 provisioning 后通过 Agent 模式发送“只回复 OK”成功返回 OK；进程列表确认 DSH 子进程命令为 Electron 二进制 + 本地 `dsh/lib/bin.js`，即由 Electron 自带 Node（ELECTRON_RUN_AS_NODE=1）运行，无系统 Node 依赖。此前 Electron45.8.3 会报 unsupported Electron runtime fingerprint，因此 downgrade 是必要约束；`ASTER_NODE_BIN`/`ASTER_DSH_BIN` 仍可覆盖。尚未验证的是正式安装包/签名/asar 下 vendor 软链与原生模块加载，仍需 electron-builder 等打包并实测 Finder 启动。
8. **测试密钥**仍待用户轮换；临时 `/tmp` 文件与 DSH 测试 home 未删除，需用户确认。

## 4. 下一步

1. 新建 `src/main/dshRuntime.js`：管理单个子进程、行缓冲 JSON-RPC、pending map、超时、shutdown 阶梯、重启；启动时用独立 `DSH_HOME`（Aster userData 下 `dsh-home`），绝不继承 `DSH_HOME=~/.dsh`。产品化改为依赖 npm `@deepseek-ai/dsh`，开发原型可先用已安装 CLI。
2. 先提供显式的“Agent（DSH）”会话模式而非替换默认聊天；在 UI 侧栏/设置中暴露开关与状态，捕获 `session.event` 的 `assistant/message`（reasoning/text）、`tool/call`、`tool/result`、`session.status`。按会话二选一后端。
3. 裁剪 34 个工具：从 profile/预设禁用不需要的工具行，留少量核心（如 read/write/bash/memoir_search？按需求定）并实测请求头/缓存影响；再处理换模型/上下文命名。
4. 再评估 DSH 的 LLM 路由方案与缓存一致性；如果继续用 pi-ai，要在 UI/文档明确 DSH 模式与直接模式的缓存行为不同，不能宣传完全相同。
