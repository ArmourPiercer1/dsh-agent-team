# 成员终端任务隔离与版本检查

2026-12-13，试用基线 [v0.3.1](https://github.com/ArmourPiercer1/dsh-agent-team/tree/v0.3.1)，分支 `codex/issue-907-shell-tasks`。基线包括尚未合入开发主线的 [PR #906](https://github.com/ArmourPiercer1/dsh-agent-team/pull/906)。本轮以独立工作树准备试用版 v0.3.2。

## [#907](https://github.com/ArmourPiercer1/dsh-agent-team/issues/907) 回归

在同一个真实 Cordis 根上分别安装 Officer 和第二个成员。修复前，第二次安装报 `SERVICE_MOUNT_FAILED`，提示 `shellTasks` 已注册。仅隔离后，退出成员的上下文仍能取到已关闭的服务。补上注销后，测试确认根上没有该服务，两个成员各自取回自己的注册表，成员退出不影响 Officer，同名成员重建会得到新注册表，最终任务中心成员列表为空。

`packages/runtime/test/a5sf-service-install.test.ts`、`shell-task.test.ts`、`pty-launch.test.ts` 共 69 项通过。Windows 的配置副本仅将仓库根切换到当前目录以兼容盘符，保留宿主选择与版本检查。回归测试使用实际服务安装与任务中心，不启动 shell。九包构建和类型检查通过。完整宿主结果以同提交托管检查为准。

## 标签工作流

[上轮版本验收](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49033273332) 在检出前找不到绑定脚本。新断言在原工作流失败。两个任务均只检出触发提交，然后执行原绑定脚本并比对请求和当前提交。异提交请求仍须拒绝。`node --test scripts/version-gate-verify.test.mjs` 24 项通过。

## 双宿主版本预检

首个提交的 [PR CI](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49040964697) 通过，另行运行的[版本预检](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49040452097)在生成前三组启动记录前失败。原先逐行执行配置文本里的标记，包括注释。用发货配置复现语法错误后，四组启动测试共用 YAML 标记解析，插件解析及预设目录以选中宿主的 CLI 为准。新测试核对实际配置的宿主行、Bash 预设、可选插件条件和预设目录。版本判分条件和历史记录保持不变。

## 登记后启动常驻终端

[第二次版本预检](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49044206959)的 D、D2、D4 通过，D3 在两个宿主都返回 `OWNER_NOT_LIVE`。成员配置阶段早于宿主登记。现由宿主等待的 `agent/created` 事件在精确对象匹配后启动常驻终端。保留底层终端所有者校验。用真实 AgentRegistry 验证同 ID 的其他代次不会触发，且启动失败会使登记公告失败。三个运行时套件共 71 项通过，运行时构建及类型检查通过。

## 启动前提检查

[第三次版本预检](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49048243852)在两个宿主的 D3 首次委派均出现 PTY 启动退出。本地 Linux 的真实注册表在三种宿主配置下均成功启动两个后端，未覆盖完整 D3。2026-12-13 用户确认继续，排查时限按同一项故障连续无进展时间计算。D3 独立探测启动器所需的命名空间，只记录状态，照常执行所有委派和验收。

[第四次预检](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49086516584)中 rc.2、rc.5 的独立 unshare 探测都返回 exit=1、denied=true、bwrap=true。新的探测只用固定参数运行 true。优先选择 unshare，受限时用 bwrap 创建独立 PID 命名空间，由同一 PID 1、同一文件和网络策略执行。两个探测都失败则拒绝，实际终端不会重试。

两项新增用例先失败，修复后四套测试共 81 项通过。Windows 路径统一后检查所有登记入口，禁止序列化模块导入 child_process。WSL 的 rc.2 真实 AgentRegistry 和 Bash 验证正常启动、仅模拟 unshare 探测失败两条路径。每条路径各运行两个后端与三种宿主配置，12 组通过，含权限轮换和脱离终端的进程清理。

[第五次预检](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49089535310)的助手探测未拒绝，但实际终端仍然退出。增加固定类别诊断，限定在启动期间，截取上限 8 KiB，结束即解绑清空。未记录终端原文。四套测试 82 项通过，WSL 用不存在的授权路径验证得到 pin-path:2，模拟 unshare 不可用时宿主工作区和轮换验证仍通过。

[第六次预检](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49092378917)在两台宿主均报告 helper=bwrap、supervisor=false、stage=bwrap-namespace、exit=1。独立探测成功，实际部署边界内再次创建失败。对公开 confine 返回的 bwrap 包装仅在完整命令匹配、独立 PID、proc 和父进程退出联动均在时保留全部宿主参数，指定同一名受信监督进程为 PID 1，去掉重复的命名空间创建。未知包装保持原状。新增正反例先红后绿，四套 83 项全过，12 组 Linux 注册表及终端验证重跑通过。

[第七次预检](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49095273279)的 rc.2 和 rc.5 全部 62 项 PROVEN，D3 每个宿主两次启动及重启均通过，越界写入均被拒绝。独立校验拒绝了不再有失败项的回执，旧清单要求 d4:ask-execute-process 必须 REFUTED。按 2026-12-12 单次审批裁决撤销该豁免，两个宿主均须明确 PROVEN。26 项版本测试通过，原始回执及其摘要绑定的判分文件可用新验证器复验。最终发布另需同一提交重新通过完整流程。

按独立复核意见修复启动取消。先清除诊断再关闭通道，保留非 Error 和只读错误。四套 84 项及运行时类型检查通过。

[第八次预检](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49097723774)的两个宿主 D3、D4 均通过。rc.2 基础 D 第二次启动的拒绝探测与首次合法任务交叠，额外计入两次模型请求，双启动不一致。保留原 initialWork 和全部断言，将原有 Leader 完成等待提到两次零请求计数之前。新增顺序检查在旧实现上失败。
