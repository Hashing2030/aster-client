# Aster 文档索引

这里集中保存 Aster 的设计调研、验证报告、阶段进度与界面截图。项目入口请先看根目录 [README.md](../README.md)。

## 研究与验证报告（`docs/research/`）

按日期与主题归档。报告保留当时结论与限制，不一定代表最新构建的全部状态；最新功能以根 README 和验证记录为准。

| 日期 | 文档 | 内容 |
|---|---|---|
| 2027-01-01 | [AI 客户端架构调研](research/2027-01-01-ai-client-architecture.md) | 独立客户端外壳 + 隔离无界面 DSH 运行时的架构调研与设计 |
| 2027-01-01 | [三厂商原生缓存最小验证](research/2027-01-01-cache-validation.md) | OhMyGPT 上 DeepSeek / Claude / Gemini 原生缓存穿透与失效对照 |
| 2027-01-01 | [多轮工具与工具总管验证](research/2027-01-01-tool-gateway-validation.md) | 多轮工具续接与“工具总管”最小验证 |
| 2027-01-02 | [DSH 集成验证记录](research/2027-01-02-dsh-integration.md) | 隔离 SDK 运行时、memoir/cache-safe/compaction、路由、归档、启动问题与边界 |

> 历史报告中提到的临时密钥文件 `/tmp/omg-validation.key` 与探针日志属于本地过程材料，不包含在仓库中，后续已被系统清理；曾被暴露的密钥应立即轮换。

## 进度档案（`docs/progress/`）

按日期保存的阶段快照；当前基线以根 README、Git 提交和 `npm test` 为准。

- [2027-01-02 项目进度档案](progress/2027-01-02/README.md)
  - [当前进度](progress/2027-01-02/01-当前进度.md)
  - [产物清单](progress/2027-01-02/02-产物清单.md)
  - [注意事项与下一步](progress/2027-01-02/03-注意事项与下一步.md)

## 界面截图（`docs/screenshots/`）

| 截图 | 对应界面 |
|---|---|
| [welcome.png](screenshots/welcome.png) | 迎宾页 |
| [model-picker.png](screenshots/model-picker.png) | 模型选择推荐 |
| [settings.png](screenshots/settings.png) | 设置抽屉 |
| [cache-hit.png](screenshots/cache-hit.png) | DeepSeek 客户端长文缓存命中 |
| [thinking.png](screenshots/thinking.png) | 流式后的思考过程与正文 |
| [agent-mode.png](screenshots/agent-mode.png) | Agent · DSH 对话 |
| [agent-tools.png](screenshots/agent-tools.png) | 工具调用轨迹 |
| [archive-open.png](screenshots/archive-open.png) | 工具归档在界面展开 |
| [helper-mode.png](screenshots/helper-mode.png) | DeepSeek 辅助规划展示 |

较早的迭代截图（`welcome-v2/v3.png`、`model-picker-v2.png`、`collapsed.png`、`conversation.png`）也保留在截图目录，用于对照 UI 演进，不代表最新布局。

## 构建产物在哪里

- 源码与文档：仓库根目录。
- 本机构建产物：`../dist/Aster-0.1.0-arm64.dmg`、`../dist/mac-arm64/Aster.app`（`dist/` 被 `.gitignore` 忽略，不提交到仓库）。
- 构建脚本与签名后处理：`../build/afterPack.cjs`、`../package.json`。
