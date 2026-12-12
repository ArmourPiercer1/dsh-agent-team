# PTY 与按工具隔离开发验证 · 2026-12-13

本记录对应 `codex/pty-sandbox` 工作树的开发验证。宿主是 DSH 0.2.0-rc.2，使用 WSL Linux 和 Node 24。工作树位于 `C:\Users\user\.codex\worktrees\pty12\dsh-agent-team`。只读宿主检出位于该树的 `tests/deepseek-harness-test-use`。未启动稳定实例，未写入宿主源码，未推送。

## 实测

| 范围 | 结果 |
| --- | --- |
| 构建 | `pnpm build` 全九包通过。运行 `node scripts/place-dist-glue.mjs` 放置启动器及宿主入口，Runtime 类型检查通过 |
| 路径、蓝图、工具上下文、审批、真实权限提交、原生搜索和子进程 | Linux 15 个套件 258 项通过。提交测试使用生产根、真实持久仓库和回调观察者。新旧范围转换由终端集成测试单独验证 |
| 内核与进程回收 | `python3 -B packages/runtime/sandbox-provider/launcher/test_prelauncher.py` 10 项通过。另运行 `python3 -B packages/runtime/test/pty-domain-linux.py`，两后端均通过 |
| 原生终端 | 已构建的运行时配合公开 Cordis、subprocess-local、sandbox-local、terminal、terminal-bash、tool-bash-persistent 包，交替执行两轮直接启动及两轮带宿主工作区限制的启动，两后端共 8 次通过 |
| 宿主接缝 | `verify-zero-core` 自检和全包覆盖检查通过。Windows 在 `spawnSync npx` 处返回 ENOENT。WSL 独立 lint 对比新增 0 项，但跨系统工作树的 Git 忽略检查未完成 |

原生终端复现时，将 `packages/runtime/test/pty-host-linux.mjs` 放到构建产物 `packages/runtime/dist` 的独立副本根目录，使其同级有 `packages/`。在该副本的父目录安装上述 DSH 公开包及 Cordis 4.0.4。分别执行 `node pty-host-linux.mjs` 和 `node pty-host-linux.mjs --host-fence`。Linux 原生临时文件系统用于数据夹具，Windows 盘映射的对象身份不能稳定满足 Landlock 验证。搜索测试使用 Linux 版 ripgrep 1.18.0 包。

终端测试检查预启动会话复用、环境保留、未授权读取被拒、临时读批准、单文件原地写入、禁止相邻文件写入、重复消费被拒、旧标识失效、权限收紧以及脱离进程组的作业结束。早期逐进程退出测试出现过残留写入。当前版本先关闭专用控制连接，使 PID 命名空间的初始进程退出，再等待宿主进程完成并关闭终端。测试以写入触发文件区分启动和撤权时间。

## 验收边界

- 审批消费在原生终端实验中使用一次性权威替身。尚无完整浏览器中从审批到终端换代的一条连续实测，也未进行第二版宿主发布验收。
- 现有持久权限记录包含操作规则。更新会触发回收和重新读取绑定。改变 OS 路径上界仍需要新的蓝图绑定，普通文件操作授权不会扩展 Bash 的权限。
- Bash 进程本身要求审批时，启动延后至获得执行凭据。禁止执行的成员没有终端。被撤销的原生会话缓存首次使用会收到旧会话拒绝，命令不自动重放。
- 省略后端固定使用 Landlock。bwrap 组合独立只写目录需要 Landlock。二者均不提供仅按一个不存在的文件名创建或原子替换的权限。
- 验证按 [实施计划](../../../../docs/plans/active/alpha5-sandbox-first/PTY-SANDBOX-BACKEND-IMPLEMENTATION-PLAN.md) 记录，未完成项不作为发布证据。

## PR #906 复核

- 初次[集成检查](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/48998465828)暴露测试文件清单变化。复核新增的蓝图、终端启动与后端测试后按原生成入口登记，11 个根未变，628 → 631，没有移除文件。
- 复现并修复审批期间文件换成目录、成员禁用 Bash 后仍有绑定、清理出错仍报告成功。回归覆盖读写两轴、序列化检查、两类硬拒绝和清理重试，见 `shell-task.test.ts`、`pty-launch.test.ts`、`a5sf-member-ask-unenforceable.test.ts`。
- 运行环境自身有额外读权限。Linux 启动器保留系统程序、库和 `/etc`，Landlock 允许读 `/proc`，bwrap 挂载隔离的 proc。不要在这些路径存放需要对成员隐藏的资料。额外程序仅授权可执行文件本身，`a5sf-confined-subprocess.test.ts` 检查其兄弟文件没有被连带授权。
- 增量复核发现缺少绑定的文件工具会沿用成员上界。当前实现保留被禁用的绑定，关闭执行、读写和网络权限，按内置工具禁用和全资源拒绝两种情况做回归，并交换 Bash 与文件工具的执行边界。Windows 本地聚合仍受子进程命令解析、路径分隔符与长路径夹具影响，CI 以 Linux 托管结果为准。
- 终版 15 个 Linux 套件 273 项通过。独立复核在构建产物上对照两成员、两种执行边界、两种工具及三种拒绝设置，24/24 通过。真实 Cordis 终端服务的四组禁用 Bash 试验均无底层启动，常驻会话未创建，显式调用与单次任务均被拒绝。

## 共享程序文件的回归

[首次检查](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49004021835/job/150727312643)和[同提交重跑](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49004021835/job/150734551751)都在固定 rc.5 宿主的搜索验收失败。按草稿流程停止标签操作，退回草稿后重新验收。搜索用例、对照结果和拒绝分类均保持原样。

本地以 pnpm 安装 `@vscode/ripgrep@1.18.0`，实测程序与包缓存共享 inode，链接数为 2。原检查拒绝它，只有单链接的副本能运行。修复限定为经执行链授权的启动程序，核对路径、类型、执行位、设备与 inode，只允许精确的读和执行授权。额外程序没有因此获得同目录读取权限。普通文件授权与遮盖路径仍拒绝多链接文件。工作区中其他名字的既有硬链接遵循路径权限，不能据此保证同一 inode 的所有别名都不可写，详见[执行面 D5](../../../../docs/design/27-execution-plane.md)。

启动器回归覆盖两种后端、程序和数据的区别、写入、可写祖先、缺失身份、替换身份及移除执行位。真实 pnpm 程序已分别验证流式和批量执行。

## 全量扫描与蓝图版本

[首次执行](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49008734245/job/150742599691)和[同提交重跑](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49008734245/job/150752378167)均已通过搜索验收，两次采集各运行 7,846 项，失败集中于源码清单、蓝图版本、过期例外和 PTY 的内部引用。按草稿流程停止标签操作并重新验收。

- 逐一登记十个新增的 TS 或 MJS 源文件，扫描实际计数 1,388，原清单计数 1,378。保留原有的重复登记、漏报和总数核对。
- 移除两处已经改用导出常量的蓝图硬编码例外。补充 v6 能读取权限上界的断言，继续用超出当前定义范围的版本检查拒绝行为。
- 终端通过沙箱公开入口取得策略序列化函数。登记此唯一导入，并检查恰好一次序列化、零进程启动和零提供方创建。
- 在独立 Linux 扫描夹具上复跑四个相关套件，95 项全部通过。

## 真实宿主的终端所有者验证

[首次检查](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49015808803/job/150765653373)和[同提交复测](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49015808803/job/150775234036)每次两轮普查均执行 7,847 项，全部通过。随后 SLICE-33 在检查所有者之前因终端类型不匹配而失败。已暂停打标签并退回草稿。

夹具给终端登记了专用名称，Bash 仍请求缺省的 shell。现在两端引用同一名称，保留原有的身份拒绝断言。Linux 原生终端测试另行检查错误后端、同名但未登记的所有者分别被拒绝，且未打开会话。两个后端在宿主外层约束下均通过。

## 宿主会话策略与外层挂载

[首次检查](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49023072659/job/150789192967)和[同提交复测](https://github.com/ArmourPiercer1/dsh-agent-team/actions/runs/49023072659/job/150797673698)均通过两轮普查，随后 SLICE-33 报会话缺少事件快照。已退回草稿。用 DSH 0.2.0-rc.2 的 session-projection 和 sandbox-policy 公开包复现。空会话现提供零序号、零继承事件及空快照，保留所有者拒绝断言。

增加 `node pty-host-linux.mjs --session-policy`。实测发现宿主将工作区本身挂载为外层沙箱根时，bwrap 会误拒绝。现在仅接受一条与授权根完全重合、覆盖全部显式挂载的外层记录。嵌套挂载、同根重复记录及跨独立根的重叠仍被拒绝。12 项启动器测试通过。两种后端都通过真实会话策略下的启动、所有者拒绝、读写限制和换代。单次授权的目标在该宿主工作区之外，使用前两种模式验证。
