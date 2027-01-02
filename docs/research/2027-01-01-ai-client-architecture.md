# 本地 AI 客户端架构调研报告

> 日期：2027-01-01  
> 状态：只读调研与设计，不含客户端实现；没有改动 DSH 配置、插件或项目数据。

## 结论先行

**推荐路线：独立客户端外壳 + 独立数据目录 + DSH 的无界面 SDK 运行时作为插件/执行内核；模型协议、Context 装配和缓存策略由客户端自己的薄层控制。**

不是从零重写 agent loop，也不是直接 fork DSH Desktop。前者会重复造插件运行时，后者会把 DSH 的整套 83 个工具、UI 插件和会话语义一起搬过来，正好违背“极简注入”和“项目信息不互通”。

路线能成立，是因为本机 DSH `0.3.0-rc.1` 已经提供了可嵌入的基础设施：

- `dsh-headless`：无 GUI、无 HTTP、无浏览器的直接运行器；
- `dsh-sdk-app`：stdio JSON-RPC 应用，适合长驻客户端接入；
- `dsh-sdk-minimal`：独立的极简 SDK profile；
- `dsh-llm-pi-ai`：支持手工声明网关、原生协议和凭证引用；
- `dsh-tool-registry-ptc`、`dsh-system-prompt`：分别提供 `run_code` 型工具呈现和分段装配、KV Cache 影响说明。

这些包以及 DSH 外壳都是 MIT。DSH 还有社区安装的缓存安全、结果准入、缓存预热和压缩插件。**但“能加载插件”不等于“当前提示词就极简”，也不等于“缓存天然稳定”**；这两件事必须由客户端的策略层约束。

四条不可妥协的设计规则：

1. **一个会话锁定一个模型路由**：协议、模型、思考档位与会改变结果封装的参数作为会话快照保存；换模型默认是新会话/新分支，不假装能延续缓存。
2. **模型可见的原生工具表在会话内不可变**：不改顺序、不改 schema、不临时增删；不常用的工具藏在一个稳定的网关工具后面。
3. **历史只追加**：动态信息、记忆、工具详情和工具结果都只能追加在末尾；已发送的 system、tools、旧消息永不原地重写。
4. **大结果在首次进入历史前就收口**：先落盘，只发“收据 + 有界预览 + 取回句柄”；不做事后截断，不自动压缩热缓存中的旧历史。

一句话概括取舍：**稳定前缀是“预算”，动态内容只能从预算末尾追加；用工具网关换掉动态工具增删，用入口收口换掉事后压缩。**

---

## 1. 本地核对到的事实

### 1.1 DSH 已经具备可复用的“内核”，不只是桌面应用

本机安装的是 `@deepseek-ai/dsh 0.3.0-rc.1`。其包说明明确区分了无界面运行器、stdio SDK 应用和最小 SDK profile；`dsh-sdk-app` 的 stdout 专用于 JSON-RPC，`dsh-headless` 不挂载 Host、HTTP 或浏览器层。将它们当作独立进程后端，比在 UI 进程里动态加载 DSH Desktop 依赖更干净。

`dsh-llm-pi-ai` 已经有面向稳定前缀的设计，例如：

- 会话内后来的 system 更新放在历史里，而不是改写初始 system；
- 对 Anthropic Messages 记录请求前缀摘要，前缀变化后不重放陈旧的带签名 thinking；
- 记录到的模型响应只会追加，不使更早的可复用前缀失效；
- 只有当上游明确支持时，才用 `inline-tools-2026-09-15` beta 在历史中追加 `tool_addition` / `tool_removal`。

这说明 DSH 内核值得复用。但同一份说明也明确：工具列表变化、压缩、图片改写等都会在变更点截断复用。它提供的是正确的接缝，不是“开了缓存就永远命中”的保证。

### 1.2 当前丰富会话的工具面有多重

我在当前 DSH 会话中只读读取了 `Tool.listTools()`：**83 个可见工具**，其 JSON 记录压缩后为 85,650 字符 / 88,392 字节。这个数**不是**供应商线缆字节数，也不是精确 token 数，还没算系统提示词、项目记忆、技能目录等注入；但量级已经足够说明：直接照搬当前 profile，会先注入数万字符的工具描述，再开始说第一句话。

所以，新产品应从一个明确的最小 preset 起步，而不是“把用户已安装的插件全部打开再说”。

### 1.3 OhMyGPT 可以承接原生协议，但缓存要客户端负责

[OhMyGPT 文档](https://www.ohmygpt.com/docs/)目前列出四种入口：OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Gemini `generateContent`；并称聊天模型可走这些协议，模型目录会标明每个模型支持的端点。Anthropic SDK 的 base URL 应设为 `https://api.ohmygpt.com`（不要在 SDK 已自动追加 `/v1/messages` 时再写 `/v1`）；Gemini 使用 `v1`，模型 ID 在主路径中。

关键是[它的 Prompt caching 文档](https://www.ohmygpt.com/docs/prompt-caching)自己说明的边界：

- 缓存命中来自稳定的前缀和同一会话的路由亲和；时间戳、请求 ID、随机排序都会在首个差异处截断；
- 同一轮次里工具顺序要一致，JSON key 顺序要稳定；
- 走 Chat Completions / Responses 时，OhMyGPT 会替 Claude 的多轮请求自动标记；**走 Anthropic Messages 时，请求按你构造的样子到达 Claude，必须在原生请求里自己放 `cache_control`**；
- 文档建议对多轮请求持续发送同一会话值：OpenAI 路线用 `prompt_cache_key`，Anthropic 路线用 `metadata.user_id`。

因此“只用原生协议”不是把 URL 换个前缀就完了：必须确保协议字段、工具顺序、缓存断点和用量字段确实穿透网关，且不被悄悄降级成 OpenAI 兼容格式。

### 1.4 原生协议不等于同一种缓存模型

| 维度 | Claude 原生 Messages | Gemini 原生生成接口 |
|---|---|---|
| 缓存命中机制 | 客户端在内容块/工具上设置缓存断点；当前官方文档还提供自动缓存顶层开关。[官方说明](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) | 隐式前缀缓存；是否命中由服务端根据前缀判断，客户端不能像 Claude 一样直接指定每个断点。[官方说明](https://ai.google.dev/gemini-api/docs/caching) |
| 序列化顺序 | 文档明确为 `tools → system → messages`，是累积前缀，改了前面就影响后面 | 当前官方 Agent 文档描述为：模型配置/内置工具 → 工具声明 → `system_instruction` → 历史与输入；`thinking_level` 改动会影响全部前缀 |
| 保留策略 | 当前文档：默认 5 分钟，另有 1 小时；写入和读取有不同计费，可用读取续期；有断点和回看窗口约束 | 当前 Gemini 4 文档：隐式缓存是机会式的，不保证保留窗口；部分模型支持显式缓存，但 Gemini 4 仅隐式。文档还列出了未来计费变化 |
| 最小规模与细节 | 按模型有最小可缓存前缀；断点数量有限，自动缓存/显式断点分配槽位，长会话可能需多个断点 | 当前 Gemini 4 系列文档给出 4,096 token 下限；短增量可能触发尾部重算；隐式缓存命中没有硬保证 |
| 对客户端的含义 | 必须“精确设置断点”，不能只在末尾加一个 prompt cache=true | 只能把前缀和顺序做得尽量稳定，并接受服务端可能驱逐或路由走冷缓存 |

这里最容易犯的错，是把 Claude 的“断点”思路直接套到 Gemini，或把 Gemini 的“稳定前缀就行”套到 Claude 上却不加 `cache_control`。

---

## 2. 极简注入：社区有两条路，但不能盲抄数字

### 2.1 按需发现工具（Tool Search / 渐进披露）

[Anthropic 的 Tool Search 工程文章](https://www.anthropic.com/engineering/advanced-tool-use)给出的问题是真实的：多个 MCP 服务接上以后，58 个工具可在开始前消耗约 5.5 万 token；其内部曾见到工具定义消耗 13.4 万 token。其方案不是全量塞定义，而是先给模型一个工具搜索入口，模型需要时再加载少量匹配工具。文章称在该类场景可把起始上下文从约 7.7 万 token 降到约 8.7 千 token；这是特定工作负载的结果，不是任意应用的固定折扣。

其[官方文档](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool)说明：所有定义仍要发送在 `tools` 数组中，只是被标 `defer_loading: true` 的定义不进入初始上下文；搜索后，匹配的工具作为 `tool_reference` 由 API 展开，并说明延迟加载与缓存可以并存。这与“为了省 token 而每轮删改 `tools`”是两回事。

Gemini 也有类似的 [tool retrieval](https://ai.google.dev/gemini-api/docs/tool-retrieval)：它能把 schema 延迟到需要时再加载；官方还说明延迟工具在初始前缀只留名字和短描述，取回后的完整 schema 追加到对话步骤里，不修改顶层工具声明块，从而不破坏更早的前缀。**但截至这次核对，它是 preview，要求 `v1beta` 的 Interactions API，且官方明确说 `generateContent` 不支持它。**

**批判：** 这是 Claude 侧的正统方案，却不是当前 OhMyGPT 路线下可统一依赖的方案。OhMyGPT 文档只承诺 Gemini `generateContent`，没有承诺透传 Interactions API 的 `tool_search`、延迟工具和思想签名。若把产品押在它上面，等于把核心体验寄望于一个未证实会被网关保留的预览能力。

### 2.2 代码执行 / Code Mode：上下文最省，产品复杂度最高

[Anthropic 的 Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)把工具呈现在文件系统里，让模型先读需要的接口，再写代码调用；文章中的案例把 15 万 token 降到 2 千。Cloudflare 的 [Code Mode](https://blog.cloudflare.com/code-mode/)则把工具转成 TypeScript API，让模型写程序、只把最终需要的结果读回来。它们对“工具很多、需要连续调用、中间结果很大”的任务确实有吸引力。

**批判三点：**

1. 15 万到 2 千是案例数据，不是你的插件目录的承诺；工具数量、描述长度、返回值大小决定收益。
2. 运行模型生成的代码需要真正的沙箱、资源限制、审批边界和凭证隔离。一个“本地客户端”不等于已经有这些。
3. 原生逐工具审批和流式调用不能直接复用；代码可能一次触发多个有副作用的调用。

DSH 自己的 `run_code` 也承认这点：它用 `run_code` 加生成的 TypeScript SDK 替代逐工具 schema，但[包文档](file:///Applications/DeepSeek%20Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-tool-registry-ptc/README.md)明确写着，固定成本与**可见定义数量**成正比，是“用生成 SDK 文本换掉逐工具 schema”，**不是保证普遍减少**；根选择、SDK、传输 schema 或可见工具集一变，缓存同样可能失效。所以 Code Mode 适合做后续重型档位，不该作为第一版默认。

### 2.3 本报告选择：固定核心 + 稳定网关 + 可检索工具库

把两种极端的折中做成产品默认：

- **少量原生核心工具**：例如读取、编辑、执行、取回归档这类高频刚需按固定顺序直接声明；数量控制在一只手量级，具体以实测决定。
- **一个稳定的网关工具**：它只有固定的短 schema，内部提供“搜索/查看接口/调用”等动作。完整参数表由插件 manifest 生成，只在搜索命中的结果里返回；模型通过同一个入口传 `name + arguments`，客户端用完整 schema 校验、走权限审批再执行。
- **技能与插件说明也进入库**：系统提示只留核心规则；技能全文、插件 README、示例和 MCP 工具描述都按需读。搜索返回精简摘要，必要时再取全文。
- **工具结果入口收口**：超过阈值的输出先写到本客户端自己的 artifacts，模型只收到预览和可读句柄。需要一个固定入口才能取回，所以它属于核心工具，不能临时加一个工具来救火。

这相当于**在客户端做“工具检索 + 单一 RPC 入口”**：Claude 和 Gemini 看到的都是固定的原生工具表，不依赖上游 Tool Search。Gemini 的客户端侧检索文档也承认应用可以自己做检索；Anthropic、Cloudflare 的共同结论是模型不需要一次看见所有声明，而不是指定唯一实现方式。

**代价也要说清：** 隐藏工具比直接调用多一次“发现/读接口”的往返；模型要通过通用入口传参数，原生 function calling 的强校验出现在客户端而不是由模型工具表天然约束。因此高频工具必须留在核心，网关适用于长尾；上线前要拿实际任务测“能否找对工具、参数正确率、多花几轮”。如果测出来下降明显，应扩大核心名单，而不是拒绝真实任务效果。

### 2.4 本地社区插件给出的另一半答案：不要事后改历史

我在当前 DSH profile 里核对到的社区实现很有参考价值：

- [dsh-cache-safe-tool-result](https://github.com/DoctorxPriestess/dsh-cache-safe-tool-result) 的核心不变量是：工具结果可以在**首次进入模型请求之前**压缩；一旦某个请求已经携带过它，字节就不再变。它把入口截断和“不要重写已交付结果”分开。
- `dsh-clear-tool-results` 的说明同样强调，在结果 materialize 前变成“收据 + 有界预览 + 回收路径”，而不是改旧消息；该包 README 目前标注已废弃，适合学习约束，不适合当依赖。
- [dsh-hypercompact](https://github.com/mrbeandev/dsh-hypercompact) 用确定性、零 LLM 的压缩和 `recall` 换小请求；但它会压缩旧历史，**天然会在压缩边界截断前缀复用**，还增加召回工具声明，不能默认与“缓存最稳”同时开启。它自己的 README 也声明 `0.3.0` 及以上未验证并会拒绝加载，这直接说明第三方插件有版本门。
- [dsh-cache-warmer](https://github.com/yoggu/dsh-cache-warmer) 只在明确开启的模型和会话里发额外请求，说明缓存预热本身也有费用、时效和路由变化风险；Gemini 官方还明确说隐式缓存没有保证的保留期，预热请求不能保证服务端不清缓存。因此它应是后续可选实验，不是 MVP 核心。

**总结：** 省 context 的优先级应是 `少声明 → 真需要时才读 → 入口截断结果 → 最后才考虑压缩旧历史`。把自动压缩放第一位，会把“省下的输入 token”赔到缓存写入和整段未缓存重读上。

---

## 3. 缓存前缀怎样做到“稳定稳定稳定”

### 3.1 先给“稳定”一个可实现的定义

供应商的命中还受 TTL、容量、路由、账号/项目和限流影响。客户端能诚实承诺的是：

> 在用户没有改变会话快照的前提下，发往同一模型、同一协议、同一上游路由的每个后续请求，其工具声明、系统提示和全部旧历史都与上一个请求的相应前缀逐字节一致；所有变化只出现在末尾。

不能承诺“每次必命中”。Gemini 的文档明确是 best-effort；OhMyGPT 的内置故障转移也意味着一次失败后可能换到另一个可用上游，换路由后的第一次当然可能是冷缓存。客户端应把真实命中率显示出来，而不是拿“理论上稳定”当结果。

### 3.2 会话快照（Session Snapshot）

会话创建时固定并持久化：

- 模型 ID、协议类型、OhMyGPT 路由/上游偏好、输出与思考相关档位；
- 核心工具定义、顺序、schema、网关协议版本；
- 系统提示段及其顺序、插件版本与启用清单；
- 适配器与序列化器版本，以及渲染后的前缀指纹。

运行中任何一项需要改变，就创建新的“缓存纪元”（新会话或明确分支）：UI 告诉用户这会冷启动缓存，并保留旧会话原样。不要偷偷改一点 system、插一个插件工具又继续同一个会话。DSH 自己也会在 Agent 开始运行后锁定 preset；客户端应把这个原则显式化，而不是等缓存突然失效。

协议与模型必须一起锁定。各模型的缓存空间彼此独立，Claude 与 Gemini 的思考块和签名格式也不可互换；把一个会话从 Claude 切到 Gemini 不只是“换个名字”，而是换原生状态机。

### 3.3 两种原生适配器，各按各的线缆格式

- **Claude Messages：** 客户端生成原生内容块，按 `tools → system → messages` 放稳定内容；在稳定的工具/系统尾部及会话增长所需的必要位置放置 `cache_control`，处理断点槽位、回看窗口和过期。不能给 deferred 工具直接挂 `cache_control`；若以后确认 OhMyGPT 透传 Anthropic 原生延迟加载，再单独启用。原生 Messages 下不要指望 OhMyGPT 自动替你标记 Claude 缓存。
- **Gemini：** 走 OhMyGPT 文档承诺的 `generateContent`；保持 `thinking_level`/模型配置、内置工具状态、函数声明及其数组顺序稳定；用实际返回的缓存用量验证是否命中。不能把 Interactions 的 `tool_search`、`defer_loading` 或 `previous_interaction_id` 当成已可用能力，除非网关后续明确支持并实测。
- **其他模型：** 可走 OpenAI Chat/Responses 作为兼容入口，但这是另一个协议/缓存域，不拿来替代 Claude、Gemini 的原生路径。

### 3.4 只追加、不改写

- 当前时间、随机请求 ID、临时提醒、RAG 片段、记忆命中都进**当轮末尾的新节点**；不要放进 system，也不要“每轮重建一个临时前缀再丢掉”。如果动态内容被放在历史中间、下次又消失，后面的所有内容都会从该点重新计费。
- 工具发现得到的接口说明、工具结果、预览收据都作为真实事件写入会话日志，后续请求原样重放。不要每次凭插件当前状态重新渲染旧消息。
- 大结果在第一次落日志前收口；调用方看到的归档路径属于本客户端，模型以后再读它会变成新的追加结果，不修改旧结果。
- 自动摘要、消息编辑、旧结果清理、重排和“智能重写历史”默认关闭。用户明确触发压缩时，把它当成一次性的新缓存纪元并提示成本；或者等缓存冷掉再做。缓存预热也不是第一版功能。
- 模型返回的思考块、工具签名字段、供应商原生 ID 等重放元数据原样保存；不要只抽成纯文本后再“重新构造”一个近似历史。
- 序列化固定：对象 key 顺序、工具顺序、段顺序、空白和编码都确定；不让 `Set`/目录遍历/本地化排序决定顺序。升级 provider SDK、pi-ai 或 DSH 时，把序列化器版本纳入前缀指纹，不能把“升级后字节变了但语义没变”当无事发生。

### 3.5 路由亲和与可观测性

- 每会话生成一个稳定、不可变的亲和 ID；按 OhMyGPT 对各协议的建议随请求发送。不要每次生成新 UUID，也不要把会泄露隐私的信息拼进去。
- 解析并记录每种协议返回的缓存用量（例如 Claude 的缓存读取/写入字段、Gemini 的缓存 token 指标），以及输入总量、输出量、请求 ID、模型路由和费用信息；统一成客户端指标，但不强行统一成同一套原始字段。
- 监控两个键：**前缀指纹是否在同一会话中变化**，以及**缓存读取占输入的比例**。指纹无故变化是程序 bug；指纹没变但命中为 0 则优先怀疑路由、TTL、最小长度或网关是否改写了请求。
- 网关失败重试时区分“同一个上游继续”与“故障转移后的新路由”；后者不要用来评估前缀是否稳定。若 OhMyGPT 不暴露足够的上游路由信息，就按保守策略把重试后的命中率单独统计。

---

## 4. 推荐架构与职责

```text
新客户端外壳（只属于新客户端）
  界面 / 凭据进钥匙串 / 模型选择 / 插件开关
  自己的项目与会话库 / 自己的 artifacts / 缓存指标
                  │  stdio JSON-RPC（或等价嵌入接口）
DSH SDK 无界面运行时（独立进程，独立 DSH_HOME / profile）
  Agent loop / Session / Tool Registry / MCP 与技能
  自定义 client bundle：
    会话快照 + 固定 core/gateway 工具面
    system 最小模板 + 按需工具库 + 入口结果收口
    provider 适配（原生协议、缓存断点、重放元数据）
                  │
            OhMyGPT
         ┌────────┴────────┐
  Anthropic Messages   Gemini generateContent
```

几个重要边界：

1. **新客户端的外壳、项目数据库、记忆、密钥和 artifacts 都在自己的目录。** 给 SDK 子进程指定独立的 `DSH_HOME` 和独立 profile，只安装“复制过来的插件代码/包”，不读取桌面 DSH 的 profile、session、credential、memory 或 projection。
2. **不要在共享的 DSH Desktop profile 上做开关，也不要让新客户端直接操作桌面 DSH 的 `cordis.patch.yml`。** DSH 的插件开关是 profile 级配置，可能影响该 profile 的每个会话；运行时配置变化还可能要求重启。新客户端需要自己的插件清单和生效时机。
3. **优先写插件，少改内核。** 最小 preset、固定工具表、网关、入口收口、缓存指标尽量通过官方 Cordis 接缝实现。只有实测发现 `dsh-llm-pi-ai` 对 OhMyGPT 的原生字段、缓存断点或重放元数据无法透传时，才维护一个范围很小的协议适配器 fork；不要把整个 DSH 内核 vendored 后乱改。
4. **把模型协议当作模型的属性。** 用户只填 OhMyGPT 密钥与选择模型，客户端从模型目录得知它应走 Anthropic Messages、Gemini 还是 OpenAI 兼容；不在主界面要求用户手填 base URL、协议、缓存开关等基础设施参数。密钥只存系统钥匙串或等价的本机安全存储，不写日志、prompt、插件配置。

### 插件兼容要分三层，不能承诺“已安装的全部照搬”

| 层级 | 例子（按本机已安装插件的依赖类型判断） | 处理 |
|---|---|---|
| A：工具/执行型 Host 插件 | 搜索、网页抓取、MCP 工具、部分技能包 | 可在独立 DSH 运行时里加载；模型只看见核心 + 网关，插件作为库条目被搜索和代理执行 |
| B：会改提示词、会话或缓存的插件 | 记忆注入、结果压缩/清理、缓存预热、自动摘要 | 不能原样直接开启；逐个审计它对前缀和历史的写入，替换成入口收口、末尾事件或明确排除 |
| C：依赖 DSH Desktop UI/会话服务的插件 | 插件图、会话管理、运行中会话面板、聊天 UI 扩展等 | 新 UI 没有这些 slot 和 store，首版不兼容；要么保留 DSH Web 前端，要么重写薄 UI，不能靠加载后端包变出来 |

还有一个隐私上的硬事实：DSH 自己的插件管理文档说明，安装的 Host 代码在进程内执行，**在 workspace sandbox 之外**。因此独立的 `DSH_HOME` 只能解决“默认解析不到 DSH 数据”，不是安全隔离边界；一个恶意或写死路径的插件仍可能读取 `~/.dsh`。如果“项目信息不互通”指严格保密而不只是不共用存储，就必须使用单独的受限系统账户、容器/虚拟机或真正的 OS 级文件/网络沙箱，并且只授予选定的项目目录访问权。插件开关是功能与信任选择，不是安全沙箱。

---

## 5. 以后动手时先验证什么（不是现在改代码）

### 验证门 A：OhMyGPT 原生协议与缓存穿透

这是最大的未知数。报告核对的是公开文档，没有密钥实测。

用同一会话、同一前缀、同一工具表，对 Claude 原生 Messages 与 Gemini `generateContent` 各连续发两次以上，检查：

- 请求是否真的按对应原生协议到达；响应中的模型/路由信息是否与选择一致；
- Claude 原生的 `cache_control`、工具/系统/content blocks 和响应里的缓存读写 token 是否被网关保留；自动缓存开关是否可用；
- Gemini 是否返回可验证的缓存输入 token，`thinking_level`、工具顺序变化是否如官方文档那样影响前缀；
- 流式工具调用、思考/签名元数据、工具结果回放是否原样可续；
- 故障转移后是否换了上游，以及缓存指标的统计口径。

若网关吞掉 `cache_control`、签名或缓存用量，优先在客户端维护一个薄的官方 SDK/原生 REST 适配器，或更换能承诺透传的网关；不要用一个“看起来仍返回文本”的 OpenAI 兼容接口掩盖不兼容。

### 验证门 B：独立运行时与插件

- 用独立 `DSH_HOME` 启动 `dsh-sdk-app`，确认它不读取桌面 profile；新客户端的数据落点与 DSH 数据库不同。
- 从一个最小 preset 开始，安装一个 A 类工具插件并验证开关只在会话边界生效；不要一开始导入完整桌面 profile。
- 逐个给插件分类 A/B/C，记录依赖的 DSH 版本和服务。尤其注意现有第三方插件里已有拒绝 `0.3.0` 以上版本的；`0.3.0-rc.1` 再新也是 RC，不能假设旧插件天然兼容。

### 验证门 C：极简接口是否真的好用

- 写一个只含核心 + 网关的最小 preset，对比当前 83 个工具 / 88 KB 记录的工具面，测量真实模型 tokenizer 下的静态前缀、每轮追加量、工具选择正确率和完成任务所需轮数。
- 让模型完成需要长尾工具的任务，检验它是否愿意先搜索、是否能正确通过网关传参；若失败率高，扩大直接可用的核心工具，而不是把全部 schema 加回来。
- 用多个不同工具库规模重复测量。如果收益只对当前插件数量成立，就不能把“省上下文”当通用结论。
- 这时再决定是否把 DSH 自带的 PTC 作为第二个可选档位；引入前单独验收沙箱、审批和缓存行为。

### 验证门 D：缓存指标与降级行为

- 每条会话显示前缀指纹版本、最近缓存读取占比、缓存写入、未缓存输入、估算节省。少一次缓存读取时能看到原因分类，而不是黑盒。
- 模拟：变更模型、变更思考档位、更换工具顺序、网关失败重转、长结果入口收口。前几个应明确产生新纪元或预期冷缓存；最后一种应保持此前缀并只追加收据。
- 只有在基础面板稳定后，才考虑缓存预热或受控压缩。自动压缩与预热默认关闭；先证明省下的钱大于写入、预热和重算成本。

---

## 6. 最终取舍

| 方案 | 判断 |
|---|---|
| 直接新建一个 DSH profile 使用 | 最快，但仍是 DSH 的客户端形态，难独立品牌/数据边界/极简 UI，不选为最终产品形态 |
| fork DSH Desktop 改皮 | 插件和 UI 全在，但继承整套 UI/插件/工具负担，和极简、独立存储冲突；维护成本高，不选 |
| 完全从零写客户端和 agent loop | 可完全控制，但重造插件运行时、工具调度、MCP、会话、原生适配与已有缓存经验；不高效，不选 |
| **独立薄客户端 + 独立 DSH SDK 无界面内核 + 受控协议/上下文层** | **推荐：最大限度复用已成熟插件与运行器，同时把直接影响缓存和 token 的模型请求层牢牢握在自己手里** |
| 第一版就全面上 Code Mode | 只在工具多且链式任务多时值回复杂度；默认不选，保留为后续档位 |
| 依赖 Gemini 原生 tool retrieval 做统一方案 | 当前只在 preview 的 Interactions API 上；OhMyGPT 文档仅承诺 `generateContent`，不选为依赖 |

这个路线也有明确代价：要接受“不是所有 DSH 已安装插件都宣称兼容”，要维护一个受控的 DSH 版本 pin，要做原生协议实测，还要接受缓存命中永远不能被客户端绝对保证。相比“先堆功能再发现上下文爆了、缓存坏了”，这些代价是一次性设计成本；而先堆后改，会把它们变成长期的结构性成本。

---

## 参考与核对来源

- [OhMyGPT 文档首页：协议、Base URL、模型目录](https://www.ohmygpt.com/docs/)
- [OhMyGPT：Prompt caching](https://www.ohmygpt.com/docs/prompt-caching)
- [Anthropic：Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [Anthropic：Tool search tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool)
- [Anthropic：Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- [Anthropic：Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
- [Google：Gemini API caching](https://ai.google.dev/gemini-api/docs/caching)
- [Google：Gemini tool retrieval](https://ai.google.dev/gemini-api/docs/tool-retrieval)
- [Cloudflare：Code Mode](https://blog.cloudflare.com/code-mode/)
- 本机只读核对：DSH `0.3.0-rc.1` 的 `dsh-headless`、`dsh-sdk-app`、`dsh-sdk-minimal`、`dsh-llm-pi-ai`、`dsh-tool-registry-ptc`、`dsh-system-prompt` 包文档；当前会话 `Tool.listTools()` 统计；桌面 profile 的插件包元数据与上述社区插件 README。
