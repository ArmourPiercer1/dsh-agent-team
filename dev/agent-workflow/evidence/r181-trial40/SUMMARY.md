# Round 181 —— `v0.3.0-trial.40` 六世界舰队：汇总

六个世界都是**干净重装**的 `.40`（spec `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.40`，
解析走本地镜像、装出来的字节用 `.40` 专属标记串验过）。每个世界由一名独立测试员跑，
互不共享 DSH_HOME，各自一个端口；同一时刻最多六个宿主在跑的不同端口上。

| 世界 | 宿主 | 端口 | 分配 | 结果 |
| --- | --- | --- | --- | --- |
| r181-w1 | 0.2.2-rc.5 | 13091 | A、B、C、E、F、G、I、J(B) | 除 I 外全过；I 见 4.1 |
| r181-w2 | 0.2.0-rc.2 | 3231 | A、B、C、E、F、G、I、J(A) | 除 I 外全过 |
| r181-w3 | 0.2.2-rc.5 | 13093 | A、B、C、E、G、I、J(B) | 除 I 外全过；J 于本轮**补跑** |
| r181-w4 | 0.2.0-rc.2 | 3233 | A、B、C、D、E、F、G、H、I、J(A) | 除 I 外全过（H 唯一一次） |
| r181-w5 | 0.2.2-rc.5 | 13095 | A、B、C、D、E、F、G、I、J(B) | 除 I 外全过 |
| r181-w6 | 0.2.0-rc.2 | 3235 | A、C、D、E、J(A)＋连续链路 | 全过 |

## 一、身份（A）

6/6 通过：`package.json` 版本都是 `0.3.0-trial.40`；装进世界的 `boot-remedy.js` 里
`grep -c 'Do NOT delete it'` 都等于 1（这条字符串只在 `.39`/`.40` 之间有差别，是"装的确实是 `.40`"的活体证据）；
skill 都来自世界自己的 `profiles/web/node_modules/dsh-agent-team`，没有指回仓库的符号链接；
启动日志都有 `remote mount: MOUNTED channel=/team-remote`。

## 二、两套 preset（B）

5/5 通过（w6 未分配）：`/api/agentPresets/list` 里 `team-standard` 与 `team-cordis`
**既不是 `broken:true`，在两台宿主上也根本没有 `broken` 字段**（条目只有 id/order/isDefault）；
`/api/agentPresets/read` 两台宿主都返回 200：standard 99–100 行、cordis 96–97 行，
`tool-schedule` 在两者里都有 `disabled: !!js ctx.get('pluginPackages')…` 守卫，
`tool-office` 只在 standard 里（cordis 没有这一行，属设计差异，不是缺行）。
rc.2 与 rc.5 上文本行数差 1 行，是宿主版本差异，不是破。

## 三、建队（C）

6/6 通过，每个世界都把四份蓝图各建一次（每次新铸 `rootSessionId`、绝对 workspace 路径）：

- `r169-deny-officer`：SUCCESS，成员 Leader＋Officer，**Officer `CREATED`**，
  `builtinToolDeny` 与 `fs/write` 绑定都不再报 `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED`（#838 的原始症状）；
- `r169-deny-broad`、`r169-complex-perm`（Leader＋Worker）、`r169-legacy-plain`（仅 Leader）：SUCCESS；
- 耐久域 `storages/team_domain.json` 里 `operations` 全部 `COMMITTED`，**没有一个世界残留 `PREPARED`**。

## 四、缺陷与偏差（本轮真正有价值的部分）

### 4.1 具名错误码（I）——**FAIL，是本轮唯一的产品缺陷**

同一件事（比如指向一份坏蓝图）在五个世界里都只看到 `MALFORMED_DTO`：

| 触发 | 外层码 | 内层 cause | 期望 |
| --- | --- | --- | --- |
| `catalog.get` 读一份坏文件 | `MALFORMED_DTO` | 同码，`details.path=…resource.kind` | `TEAM_BLUEPRINT_FILE_UNREADABLE` |
| `team.create` 用坏蓝图 | `MALFORMED_DTO` | 同码，`details.sourceName=r181-broken.yaml` | `TEAM_BLUEPRINT_FILE_UNREADABLE` |
| `team.create` 用不存在的 blueprintId | `MALFORMED_DTO` | 同码，`details.reason=blueprint-not-found` | 一个"找不到"的具名码 |

好消息：**不是 `internal-error`**，消息把人话写清楚了（哪一行、哪个字段、哪个源文件），
所以要修的是"码的词汇表"，不是"人看不懂"。
坏消息：三种语义完全不同的失败共用一个码，客户端除了读中文消息没法分支处理。
`TEAM_BLUEPRINT_DIR_UNREADABLE` 在 `team.create` v2 上没有可触发入口（闭集里没有 `blueprintDir` 参数），
六个世界都没能触发，按 UNKNOWN 记，不当 PASS。

### 4.2 坏蓝图不影响目录（G）——PASS

5/5 通过：把 `resource.kind` 改成非法值后，`catalog.list` **整体仍然 200**，
该条 `revisionStates[0].migrationState = "unreadable"`、`broken` 是那句可读的字段级说明，
好蓝图全部还是 `current`。这份坏蓝图是测试员在世界自己的 `blueprints/` 里放的，
证明"用户放坏文件不会把整张目录搞死"。

### 4.3 建队失败不留垃圾（D）——PASS

w4/w5/w6 各自制造了一次失败（坏 blueprintId），三次表现一致：
失败的 root 没有留下 session 目录、`team_domain` 里没有它的行、没有 `PREPARED` operation、
没有孤儿 child session；同一个 root 换成合法蓝图重试成功。

### 4.4 revive 与 COLD anchor（E、H）

E 6/6 通过：重启后日志逐 root 出现 `ISSUE #826: revived durable Team root`，`team.listRoots` 里全部 `live=true`。

H（#831 的回归）只在 w4 跑成一次：定位到 anchor `team-root`，只删它的 sessions 目录，
重启后宿主活着、`catalog.list` 200、还能建新队，日志是
`ISSUE #838: the anchor Team root 'team-root' is COLD (session-persistence-not-found …)`，
**没有 `BOOT_FAILED`**；`team.listRoots` 里这一行 `live=false` 并带
`TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE`。这正是上一轮想要的行为。
其余五个世界因为时间/风险判断没跑，记 UNKNOWN。

### 4.5 `team.create` 落在 boot 窗口（F）——4/4 PASS，但有一个边角

w1/w2/w4/w5 都在拿到 token 后 0.2 s 内发 `team.create`：两次都 200/`ok:true`，
没有 `internal-error`、没有 `details.reason=runtime-not-ready`，成员与 operation 都落了耐久。

边角：w1 有一次在**路由挂载之前**打到 `/team-remote`，得到 HTTP **405**（SPA fallback 的方法不允许），
请求没进到 create，也没留下任何 root/child/`PREPARED`；等路由挂上（492 ms）后同一请求 200/950 ms。
这不是 Team 层的错，但客户端在启动窗口里会看到一个"方法不允许"，值得将来换成一个更说明问题的状态。

### 4.6 补救话端到端（J）——A 12/12 ×3、B 15/15 ×1，另有两次是**驱动自己的错**

- 变体 A（首次启动被打断的 home）：w2、w4、w6 三次都 `ok=True`，12/12 PASS；
  补救话同时写明"从未跑过队 / 真跑过队"两种现场，点名真实 unit 路径，第 3 次启动 HTTP 起来、0 条 `bootstrap FAILED`、stamp 补齐。
- 变体 B（有行、但缺 stamp）：w3 补跑 `ok=True`，**15/15 PASS**，包括"补救话明说 do not delete it 且提到 rows"、
  "第 3 次启动后行数仍是 5,9,5"、"删了就打 anchor 冲突且补救话点名 `'team-root'`、`/sessions`、restore unit、不要删 session store"。
- w1 与 w5 的 B 跑出了 `ok=False`，唯一失败项 `boot3_restored_home_keeps_its_rows`：
  **驱动把行数硬编码成 `2,3,2`**，而这两个世界已经建过四个队，真实行数是 `6,11,6` / `8,13,6`。
  也就是说两次"失败"是探针在拿一个常量量一个会变的世界——**驱动缺陷，不是产品缺陷**。
  驱动已改成"与 BOOT-1 时这一世界自己的行数比较"，改完在 w3 上重跑得到 15/15。

## 五、诚实边界

- 以上全部是**宿主控制台文本 + HTTP 响应字节 + 耐久域 JSON** 层面的证据。
  **真实浏览器 GUI 从未打开过**，所以"GUI 上好了"这句话本轮仍然不能说。
- 补救话仍然是**建议**，插件不会替用户删/移任何数据；本轮验证的是"话对不对、人照着做能不能起来"。
- UNKNOWN 一律不算 PASS：H 五世界未跑、I 的 `TEAM_BLUEPRINT_DIR_UNREADABLE` 无可触发入口、
  w5 的 `TOOL_DENY_UNKNOWN_NAME` 未触发——最后这条经查是**预期如此**：
  该码在工具被拒时返回，不是建队时的校验，蓝图 deny 一个本机不存在的工具名不报错是设计行为。
- 同一天还有一次门禁是红的（`gate-588399643-r4.log`，8/10），已单独记账：
  死代理造成的 void run，同一 head 的 r5 与证据提交都是 10/10。

## 六、六世界的收尾状态

六个端口 13091 / 3231 / 13093 / 3233 / 13095 / 3235 收工后全部回到 `000`（`curl` 000、`ss` 无监听）；
没有测试员在仓库里改过源码，没有 git 操作；证据里的 token 都脱敏成 `token=<redacted>`。
