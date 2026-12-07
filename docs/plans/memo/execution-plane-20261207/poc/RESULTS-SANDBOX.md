# PoC — 沙箱后端：bwrap 到底能做什么，能不能用在 PTY 上？

> 对应 04 问题 1（confiner 用哪个后端）与问题 10（终端归谁）。
> 用户提出的疑问是：“当初选 Landlock 是因为 PoC 认为 bwrap 不能拒读；bwrap 现在能力够了吗？
> 如果够了，能不能改成沙箱适配器 + 可选后端？”
>
> 结论：**能隐藏已知子路径（内核强制），但“拒读”没有属性级维度；而且 bwrap 不能用作 PTY 启动器**
> ——它会多 fork 一层，payload 不再是会话首进程。因此“默认 Landlock + 可选 mount 后端”成立，
> 但 `mount` 后端的 `ptySafe` 必须是 `false`。

- 日期：2026-12-08
- 环境：`Linux 6.18.33.2-microsoft-standard-WSL2`，`bubblewrap 0.11.1`，`Python 3.14.4`
- 脚本：[`bwrap-pty-probe.py`](./bwrap-pty-probe.py)；原样输出：[`raw-sandbox.log`](./raw-sandbox.log)
- 性质：**微 PoC**。不证明端到端可用，只回答两个具体问题。

---

## 1. 问题 A：bwrap 能“拒读”吗？

三种写法，同一份数据（`/tmp/dr/hide/s.txt` 内容 `SECRET`）：

```text
$ bwrap --ro-bind / / --dev /dev --proc /proc -- cat /tmp/dr/hide/s.txt
SECRET                                            ← 对照：整盘只读挂载，读得到

$ bwrap ... --tmpfs /tmp/dr/hide -- cat /tmp/dr/hide/s.txt
cat: /tmp/dr/hide/s.txt: No such file or directory  ← 隐藏：路径不存在
rc=1

$ bwrap ... --bind /dev/null /tmp/dr/hide/s.txt -- cat /tmp/dr/hide/s.txt
cat: /tmp/dr/hide/s.txt: Permission denied          ← 遮蔽：路径存在但不可读
rc=1
```

**读法**：

- `--ro-bind / /` 之后**后来者覆盖**：`--tmpfs` 用空目录盖住，`--bind /dev/null` 用空设备盖住。
  两者都是 **mount namespace 的内核强制**，不是库层拦截。
- 所以“在允许的父目录里藏掉一个**已知**子路径”这件事，bwrap 能做，Landlock 做不到
  （Landlock 只有正规则，没有“允许 A 但排除 A/B”）。
- 但 bwrap **没有属性级 / 模式级拒读**：不能写“隐藏所有 `*.key`”，也不能“默认拒绝读、只允许例外”。
  每一条隐藏都必须在启动时把路径**枚举**出来，且目标路径必须存在
  （不存在时 bwrap 的行为与竞态是一个已知问题，见 openai/codex#65781）。
- 因此当初 PoC 的结论“bwrap 不能拒读”**只在“属性/模式级”这个问法下成立**；
  本次需求（隐藏已知子路径）它是满足的。**旧结论需要按这个更窄的问法修正**。

**另一个发现：禁网不需要 bwrap。** `landlock-prelauncher.py` 已经用
`unshare(CLONE_NEWUSER|CLONE_NEWNET)`（ctypes，无 bwrap 依赖）实现网络拒绝
（`enter_netns()`，见该文件第 156–204 行）。所以 bwrap 在 v1 里**只剩一个用途**：隐藏子树。

---

## 2. 问题 B：bwrap 能当 PTY 启动器吗？

同一套 PTY 夹具（`pty.openpty()` → 子进程 `setsid` + `TIOCSCTTY` → `execv(bwrap …)`），
只换 bwrap 的 namespace 开关。`launcher_pid` 就是宿主 `spawnTerminal` 拿到的那个 pid。

```text
$ python3 bwrap-pty-probe.py bwrap-net
{"mode": "bwrap-net", "launcher_pid": 16,
 "ids_raw": "… IDS 18 18 16 18 …",            ← pid 18, pgrp 18, sid 16, tpgid 18
 "ctrl_c": "… ^C … ALIVE_@@@",                ← Ctrl-C 打断 sleep，shell 存活
 "jobs": "… [1] 20 / [1]+ Running sleep 5 &",  ← 作业控制在
 "waited": true}

$ python3 bwrap-pty-probe.py bwrap-pid
{"mode": "bwrap-pid", "launcher_pid": 24,
 "ids_raw": "… IDS 3 3 0 3 …",                ← pid 3（pidns 内）, sid 0（会话首进程在 ns 外，不可见）
 "ctrl_c": "… ^C … ALIVE_@@@", "jobs": "… [1] 5 … Running …", "waited": true}

$ python3 bwrap-pty-probe.py bwrap-all
{"mode": "bwrap-all", "launcher_pid": 33,
 "ids_raw": "… IDS 3 3 0 3 …", "ctrl_c": "… ALIVE_@@@", "jobs": "… [1] 5 …", "waited": true}
```

**读法**：

- `bwrap-net`：`pid 18 ≠ launcher 16`，`sid = 16 = launcher`。
  **payload 不是会话首进程**，bwrap 在中间多了一层。bash 能自己 `setpgid` + `tcsetpgrp`
  把前台抢回来，所以“看起来一切正常”——但正确性押在 **payload 的作业控制实现**上
  （bash 会，pwsh 无证据，未来的 shell 无证据）。
- `bwrap-pid` / `bwrap-all`：进了 pid 命名空间后，`getsid(0)` 返回 `0`——
  会话首进程在命名空间外，**宿主根本看不到谁是会话首进程**。
  作业控制仍然能用（`[1] 5 ... Running`），但“终端归谁”这个问题已经无法回答。
- 三条都通过 Ctrl-C 与 `jobs` 的功能检查。**功能可用 ≠ 满足不变量**：
  01 §5 的不变量是“终端只有一个所有者，且不依赖 payload 抢前台”，bwrap 三条都不满足。

**结论**：`mount` 后端的 `ptySafe = false`。PTY 类 plan 若需要 `hideSubtree`，
编译期拒绝（`SANDBOX_BACKEND_UNAVAILABLE`），提示“把范围拆成兄弟目录，或改用一次性子进程工具”。

---

## 3. 这份证据改变/确认了什么

| 位置 | 变化 |
| --- | --- |
| 04 问题 1 | 从“两个后端并列、按需选”改为“**适配器 + 可选后端**”，并把 `ptySafe` 写成能力位 |
| 02 §3 | 能力矩阵的“隐藏子目录”一格补上 bwrap 的实测做法与限制（按路径枚举，不是模式） |
| 02 §3.2 | 后端能力表：`landlock` 默认且 `ptySafe`；`mount` 仅 `hideSubtree`、`ptySafe: false` |
| 03 A17 | 新增验收：需要 `hideSubtree` 的 PTY plan 必须在编译期被拒 |
| 03 风险表 | “bwrap 不可用”的影响从“无法 netns”缩小为“无法隐藏子树”——禁网不依赖它 |

## 4. 本 PoC 没有回答的

- `hideSubtree` 目标路径**不存在**时的行为与竞态（codex#65781 记录的问题），留给 P2 实现时处理。
- bwrap 的 userns 可用性探测（Ubuntu 24.04 的 `apparmor_restrict_unprivileged_userns` 等），
  留给后端 `probe()` 的实现要求。
- macOS seatbelt / Windows ACL 的任何行为——v1 不承诺（04 问题 6）。
