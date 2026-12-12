# Qoder 验证记录

更新日期：2026-12-12。当前候选源码与包版本：0.2.2；基于 main@fe22837，尚未在本轮提交发布中心。

## 正式版整理

源码、依赖、构建、CI、用户说明与发布流程仅面向 Qoder。保留 MCP、Hook、面板、技能与领域账本，移除其他宿主入口、界面、调试服务、依赖与投稿资料。版本从插件 manifest 注入运行时。构建包自包含，附带第三方许可和哈希清单。

本版自动验证结果与包哈希见 dist/qoder-release-validation.json、dist/qoder-package-report.json 和 dist/SHA256SUMS.txt。包验证覆盖独立解压运行、MCP 握手、20 项工具发现、资源读取、Hook、项目隔离、并发写入、归属与旧结果拒绝，以及面板握手和刷新。领域回归覆盖计划、依赖、版本、取消、存储与排序。

2026-12-12 在 Windows / Node.js v24.22.1 下 npm ci --ignore-scripts 安装成功，npm run check 的 51 项测试及发布检查全部通过，git diff --check 通过。解压包实际 MCP 握手返回 0.2.2。ZIP 为 356431 字节，SHA256 bae2113c76e08854d4a0a2fcb0ea64271ecc3cc03bbd30fef485e7dc832e3405。包含已合并的中英文面板与严格并发环境变量解析变更；未重新安装本次候选包到用户的 Qoder 环境。

## 已有 Qoder 实机依据

下列观察来自 2026-11-18 至 2026-11-19 的 Qoder Desktop 0.5.14 stable，先于本轮正式版整理，仅作为历史验证样本，不能视为新 ZIP 的重新安装验收，也不构成插件的版本门槛。

- 插件校验通过后，Windows 导入阶段出现临时目录重命名 EPERM。此前经用户授权手动安装成功，并核对安装文件哈希。此历史处理不代表正常 ZIP 导入问题已由插件解决。
- 技能可发现，真实模型收到 Hook 注入的宿主 sessionId 和项目路径；桌面共享 MCP 不能使用启动 cwd 代替当前项目。
- 右侧 Apps 菜单实际显示“任务”。已有会话显示正确计划，新会话显示空状态；真实模型规划后，已打开面板自动出现清单，聊天也内联显示。
- 主题通知可能省略 theme；面板保留最近主题，并通过部分上下文更新回归。
- 独立单事项验收中，父会话通过原生 create_chat_session(callbackMode:supervise) 创建左侧可见子聊天。子会话自身 claim → progress → complete，真实会话 ID 与账本一致，宿主完成回调送达，父会话读取后确认通知，面板显示 1/1 完成。
- 宿主保存 delegationParent 父子关系，但该构建左侧列表没有可视缩进；固定聊天工具栏按钮也未发现可用插件接口。

## 正式版实机待验收

本次纯 Qoder 候选 ZIP 的重新安装/更新、原生多层聊天委派、跨设备执行和真实执行中断恢复仍需实机验证。历史单事项结果不扩展为全部通过。

## 接口依据

- [Qoder Plugins](https://docs.qoder.com/qoder/plugins)
- [Plugin Reference](https://docs.qoder.com/cli/plugins-reference)
- [CLI Plugins](https://docs.qoder.com/cli/plugins)
- [Hooks](https://docs.qoder.com/cli/hooks)
- [Subagent](https://docs.qoder.com/cli/subagent)

面板会话元数据 com.qoder/turnContext.sessionId 在 Qoder 0.5.14 上有实测兼容证据；插件不锁定 Qoder 版本，宿主能力差异应按实际发现和发布前实机验证处理。缺身份或项目歧义时拒绝猜测。更多界面限制见 qoder-host-ui-integration.md。
