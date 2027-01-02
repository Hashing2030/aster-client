# Aster 项目进度档案（2027-01-02）

本目录记录 Aster 桌面 AI 客户端在 2027-01-02 晚间的交付状态、本机产物和后续注意事项。它是 `aster-client` 文档树中的阶段快照，最新使用说明以 [项目 README](../../../README.md) 和 [文档索引](../../README.md) 为准。

## 一句话状态

Aster 已是**本机可运行、可打包的原型**：普通对话的三家原生协议、流式思考、缓存、密钥链录入和 AI 语义界面已验证；隔离 DSH Agent 模式、工具归档查看/清理、三家动态 DSH 路由已实现并有真实或无界面验证。剩余主要卡点是 **LaunchServices/Finder 双击启动、正式签名/公证、全量模型选择器的可见 UI 复测**。

## 当前基线

| 项目 | 状态 |
|---|---|
| 源码目录 | `/Users/liuzhaoyang/Documents/untitled folder/aster-client` |
| 公开仓库 | [Hashing2030/aster-client](https://github.com/Hashing2030/aster-client) |
| 当前分支 / 提交 | `main` = `216652d`，与 `origin/main` 同步 |
| 工作区 | 生成档案时 `git status` 干净 |
| 测试 | `npm test` = **17 项全部通过** |
| 平台 | macOS arm64；Windows/Linux 未验证 |
| Electron | 44.11.5（DSH 指纹白名单支持的版本） |
| DSH | `@deepseek-ai/dsh@0.3.0-rc.1`，作为 Aster 自己的 npm 依赖 |
| 最新 DMG | `aster-client/dist/Aster-0.1.0-arm64.dmg`，约 305MB |
| 最新应用 | `aster-client/dist/mac-arm64/Aster.app`，约 940MB，ad-hoc 签名 |
| 已安装副本 | `/Applications/Aster.app` 已替换为最新构建；旧副本备份在 `/tmp/Aster-old.app` |
| 运行中进程 | 写档时可见 `/Applications/Aster.app/Contents/MacOS/Aster`（PID 会变化） |

## 文件索引

- [01-当前进度.md](01-当前进度.md)：按模块列出已完成、已验证、尚未验证的内容。
- [02-产物清单.md](02-产物清单.md)：仓库、安装包、截图、验证文档及常用命令。
- [03-注意事项与下一步.md](03-注意事项与下一步.md)：安全、操作偏好、已知限制和递进计划。

## 先看什么

1. 要用或发给别人看：打开仓库 [README](https://github.com/Hashing2030/aster-client#readme)。
2. 要了解哪些是真实站得住脚的验证：看 [02-产物清单.md](02-产物清单.md) 和 [DSH 集成验证记录](../../research/2027-01-02-dsh-integration.md)。
3. 要继续开发：先看 [03-注意事项与下一步.md](03-注意事项与下一步.md)，尤其不要自动抢桌面前台、不要把“未验证”当“禁止选择”、不要做已延后的尾部蒸馏压缩。
