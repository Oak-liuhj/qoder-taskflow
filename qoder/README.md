# Taskflow for Qoder

[English](README_en.md) · [源码与问题反馈](https://github.com/Oak-liuhj/qoder-taskflow) · [更新记录](CHANGELOG.md)

**Qoder 的持久任务编排插件。** 把复杂目标拆成任务树，按依赖推进；主会话把控目标和决策，具体事项交给 Qoder 原生聊天子会话执行；每一步的过程、验证、结果和产物都持久保存，跨对话轮次和重启不丢失。

当前版本：**0.2.2**（2026-12-12）。插件广场提交状态见 [发布记录](https://github.com/Oak-liuhj/qoder-taskflow/blob/main/marketplace/SUBMISSION.md)。

## 目录

- [功能](#功能)
- [快速开始](#快速开始)
- [工作方式](#工作方式)
- [常用说法](#常用说法)
- [任务面板](#任务面板)
- [MCP 工具](#mcp-工具)
- [数据与权限](#数据与权限)
- [兼容范围](#兼容范围)
- [从源码构建](#从源码构建)

## 功能

| 能力 | 说明 |
| --- | --- |
| 持久任务树 | 稳定任务 ID、父子关系、依赖、完成标准与历史，跨对话轮次和重启保留。 |
| 增量维护 | 通过对话增补、修改、取消、调整顺序；继续未完成事项时保留已有结果。 |
| 主会话决策、子会话执行 | 主会话把控目标、方向和决策并管理子会话；子会话只执行分派事项，遇到决策先请示主会话。 |
| 原生聊天委派 | 独立事项调用 Qoder 原生 create_chat_session，子会话以自己的真实身份认领任务。 |
| 执行记录 | 保存可观察操作、验证、阻塞、最终摘要和产物位置；旧尝试和旧版本的结果会被拒绝。 |
| 会话任务面板 | 右侧“任务”入口自动绑定当前会话，展示层级清单、状态、进度、决策请示与详情。 |
| 可靠存储 | 按项目路径隔离；原子保存、带租约的跨进程写锁，损坏的账本保留原文件。 |

## 快速开始

### 1. 准备环境

运行 MCP 和 Hook 需要 **Node.js ≥18.20**，且 `node` 可从 PATH 启动。已实测 18.20.8、20、22、24；18 和 20 已停止官方维护，建议使用 22 或更新的 LTS。安装包已包含运行依赖，无需在插件目录执行 npm install，也无需配置额外模型密钥。

### 2. 安装插件

Qoder 桌面：**扩展 → 插件 → 添加插件 → 上传插件**，选择 `qoder-taskflow-0.2.2.zip`，按宿主提示重新加载。插件广场公开后，也可搜索 qoder-taskflow，确认作者 Oak-liuhj 和源码仓库后安装。

支持插件 CLI 的 Qoder 环境可验证并安装解压后的目录：

```sh
qoder plugins validate ./dist/qoder-taskflow
qoder plugins install ./dist/qoder-taskflow --scope local
```

CLI 名称和插件入口随产品版本变化；仅有 qodercli 时使用它实际提供的子命令。安装后检查 taskflow MCP 已连接、技能和命令已加载。

### 3. 开始一个任务

在项目主会话输入：

```text
使用 Taskflow，为当前项目实现文档导入功能。
先建立持久任务树，按依赖执行；独立复杂事项创建原生聊天子会话。
保留实际过程、验证结果和产物，先保存结果再向直接父任务汇报。
```

也可以用 `/` 选择 taskflow 技能，或使用命令：

| 命令 | 作用 |
| --- | --- |
| `/taskflow <目标或调整>` | 规划、执行或继续持久任务树 |
| `/taskflow-status` | 只读查看当前任务树、阻塞、待决策请示和结果 |

## 工作方式

### 主会话与子会话

| 角色 | 负责 | 不做 |
| --- | --- | --- |
| 主会话 | 拆解目标、建立和调整计划、分派事项、答复子会话请示、核对结果 | 具体事项优先交给子会话，不替子会话认领或提交结果 |
| 子会话 | 认领并执行分派给自己的事项，记录过程和验证，保存最终结果 | 不自行做决策，不修改、取消或移动分派给自己的事项 |

“主会话不亲自执行”由技能和提示约束，插件不做强制；下面的请示与权限规则由 MCP 在账本层面校验。

### 决策请示

1. 子会话遇到需要决策的情况（要求不清、方案取舍、范围或完成标准变化、删除数据、发布部署等不可逆或对外操作）时，调用 `taskflow_ask` 写清问题、备选方案、建议和影响，然后停下相关工作。
2. 主会话调用 `taskflow_decide` 记录决定并发回子会话；会改变用户目标的决定，主会话先问你。
3. 子会话读取决定后按决定继续。有待答复请示时，子会话不能报告完成。
4. 请示绑定当前执行尝试，事项被修改或执行失效后自动过期。待决策请示会显示在任务面板中。

### 委派与回调

- 父会话通过 `taskflow_start` 取得 dispatch，用 Qoder 原生工具创建可见聊天子会话；子会话用自己的 Hook 身份 `taskflow_claim` 认领。
- 默认委派深度 2、全树并发 2；等待下级的事项可用 `taskflow_wait` 释放名额。
- 父会话接收 supervise 回调，核对持久结果后确认通知。文件、终端和浏览器操作使用 Qoder 自身能力，插件不内嵌 Agent 替代原生聊天。

### 接续旧计划

新会话接续旧计划需调用 `taskflow_attach` 并提供旧根会话 ID。若旧计划还有活动事项，先确认实际执行已中断，再在负责的会话暂停。MCP 重启不会自动暂停或重跑其他会话的工作。

## 常用说法

| 想做的事 | 可以这样说 |
| --- | --- |
| 只做计划 | “本轮只规划，暂不执行” |
| 继续 | “继续未完成事项，保留原 ID 和结果” |
| 增补 | “在 T-002 下增加校验” |
| 修改要求 | “将 T-003 的要求改为支持 TXT” |
| 查看状态 | `/taskflow-status` |

普通聊天清单和宿主临时 todo 不会自动写入 Taskflow。

## 任务面板

会话右上角 **Open sidebar → More tools / + → Apps → 任务** 打开面板。面板自动绑定当前会话，无计划时显示空状态，可见时自动刷新；模型调用 `taskflow_plan` 后，聊天内也会展示清单。宿主不支持 MCP Apps 时，`taskflow_status` 仍返回结构化状态。

## MCP 工具

| 分类 | 工具 |
| --- | --- |
| 查看 | `taskflow_status`、`taskflow_panel`、`taskflow_notifications` |
| 计划 | `taskflow_plan`、`taskflow_attach`、`taskflow_add`、`taskflow_update`、`taskflow_cancel`、`taskflow_reorder`、`taskflow_focus` |
| 执行 | `taskflow_start`、`taskflow_claim`、`taskflow_assess`、`taskflow_progress`、`taskflow_complete`、`taskflow_wait`、`taskflow_resume`、`taskflow_pause` |
| 决策 | `taskflow_ask`（子会话请示）、`taskflow_decide`（仅主会话答复） |

## 数据与权限

- 账本保存在 `QODER_PLUGIN_DATA/projects/<项目路径 SHA256>/taskflow.json`；宿主未提供数据目录时回退至 `~/.qoder/taskflow`。卸载或清理插件数据前应自行备份。
- Hook 注入宿主提供的真实会话身份、项目路径及已有计划提示。模型调用工具必须传入这些身份；缺项目路径时拒绝操作。面板仅按宿主会话元数据精确查找计划，项目身份冲突时拒绝猜测。
- 插件不读取模型密钥，不修改宿主数据库、二进制和全局配置。账本内容和执行摘要会作为工具结果提供给当前 Qoder 会话。

## 兼容范围

插件不在 manifest 或运行时代码中锁定 Qoder 版本，也不会检查宿主版本；它按 Qoder 实际提供的公开 Plugin、Hooks、MCP stdio、MCP Apps 和原生聊天能力工作。已有实机依据来自 Qoder Desktop **0.5.14 stable**，仅作为历史验证样本，不构成最低或最高版本要求。自动化验证见 [docs/qoder-adaptation.md](https://github.com/Oak-liuhj/qoder-taskflow/blob/main/docs/qoder-adaptation.md)。

以下仍需实机验证或依赖宿主：

- 原生聊天工具必须在当前环境实际发现；多层原生聊天委派、跨设备执行与真实中断恢复尚未实机验证。
- 面板依赖 MCP Apps；宿主尚未开放固定聊天工具栏按钮和左侧会话缩进配置，本包入口位于 Apps 菜单。详见 [docs/qoder-host-ui-integration.md](https://github.com/Oak-liuhj/qoder-taskflow/blob/main/docs/qoder-host-ui-integration.md)。

## 从源码构建

开发和构建需要 Node.js ≥20。

```sh
npm ci --ignore-scripts
npm run check
```

检查会构建并验证 `dist/qoder-taskflow-0.2.2.zip` 和 `dist/qoder-taskflow/`，同时生成逐文件哈希、依赖许可证清单与 `dist/SHA256SUMS.txt`。仅构建运行 `npm run build`。开发和发布流程见 [docs/DEVELOPMENT.md](https://github.com/Oak-liuhj/qoder-taskflow/blob/main/docs/DEVELOPMENT.md)、[docs/PUBLISHING.md](https://github.com/Oak-liuhj/qoder-taskflow/blob/main/docs/PUBLISHING.md)。

## 许可

本项目采用 Apache-2.0；打包的第三方库许可随包附于 THIRD_PARTY_NOTICES.txt。这是社区插件。
