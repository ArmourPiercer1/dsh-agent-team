# 11 · 合并门与判定语言

> 本篇承载 `04-decision-register.md` 的 19 条当前裁决：T11 #6–#7 / #9 / #14 / #21 / #23–#25、T12 #27–#29、T4 #10、T11 #8 / #10 / #19 / #20；第 230 轮补入 3 条：T11 #16、T11 #17、T12 #36。按腿与判词重排；逐主题台账是 04 的对应 T 行。

合并门只有一条命令：`scripts/ci-pr-gate.mjs`（4014 行，`scripts/ci-pr-gate.mjs:1`）。它跑一组有序的腿，把每条腿的结论写成一行机器可读的 token，最后写一行总结 token。判定不是"CI 绿了"，而是"这棵树在**这个**种群上被**这些**腿判过，且判词自洽"。

本文件描述四件事：十二腿各自的判据与失败码；三处必须相等的腿声明及其执行机制；判词通道的语法与 fail-closed 定律；以及 census、证据边界、验收等级、标记门四块与判定直接相扣的语义。单条产品约束的正文与 104 条清单不在本文，见[第 10 篇](10-constraints.md)。

## 11.0 一句话定律

门不承诺"测试通过"，只承诺"没被测量的东西不会被报告成绿的"。这条定律由一个 token 的**缺席**来执行，而不是由一条注释来提醒：`scripts/ci-pr-gate.mjs:42` 把两条装载规则写在文件头——缺 `DSH-CI-VERDICT` 即 fail，skip 必须被点名而永不静默。

---

## 11.1 十二腿的种群与顺序

`LEG_ORDER` 是规范性的，声明在 `scripts/ci-pr-gate.mjs:167-180`，共 12 个名字，顺序即执行顺序，注释 `:163-166` 给出排序理由：cheap-first，一棵 `graph.yaml` 坏掉或 typecheck 坏掉的树不该先付五分钟 scratch build。

| 位次 | 腿名 | 一句判据 | 定义行 |
| --- | --- | --- | --- |
| 1 | `graph-parse` | 编排图能被解析成非空 mapping | `scripts/ci-pr-gate.mjs:2366` |
| 2 | `kit-home-guard` | kit 行配置的自锁 choke-point | `scripts/ci-pr-gate.mjs:2402` |
| 3 | `state-freshness` | 恢复指针与当期合同一致 | `scripts/ci-pr-gate.mjs:2439` |
| 4 | `temporary-markers` | 标记集等于基线集 | `scripts/ci-pr-gate.mjs:2509` |
| 5 | `append-only-log` | 执行日志只追加 | `scripts/ci-pr-gate.mjs:2431` |
| 6 | `install` | 锁文件可冻结安装 | `scripts/ci-pr-gate.mjs:2518` |
| 7 | `eb3-governance` | CI 层种群与脚本判词 | `scripts/ci-pr-gate.mjs:2540` |
| 8 | `blueprint-fence` | blueprint 版本污染无新增 | `scripts/ci-pr-gate.mjs:2587` |
| 9 | `typecheck` | tsc 全包干净 | `scripts/ci-pr-gate.mjs:2611` |
| 10 | `lint-identities` | lint 身份集无新增 | `scripts/ci-pr-gate.mjs:2620` |
| 11 | `artifacts-at-head` | HEAD 自带其构建产物 | `scripts/ci-pr-gate.mjs:2639` |
| 12 | `census` | 红点身份集相对基线无新增 | `scripts/ci-pr-gate.mjs:2670` |

`graph-parse` 排第 1 不是因为它便宜，而是下游 `state-freshness`（第 3 条）要读 `dev/agent-workflow/graph.yaml`（路径常量在 `scripts/ci-pr-gate.mjs:161`）；`install` 排在 7 号之前是硬依赖，`eb3-governance` 的脚本用 acorn 解析并 spawn 子检查器，需要已安装的树（`scripts/ci-pr-gate.mjs:2537`）。

`census` 是唯一默认可选的一条：`OPTIONAL_BY_DEFAULT = new Set(['census'])`（`scripts/ci-pr-gate.mjs:189`），理由写在 `:182-188`——它是最重的一条腿，协调者合并中途要的是亚分钟级的默认。可选不等于豁免，`11.4` 与 `11.5` 给出它与 `--full`、`--only`、`--allow-refused` 的三种不同关系。

---

## 11.2 逐腿判据

每一小节固定六项：判什么、代码在哪、失败时的具体发现码或判词、可豁免性、与其他腿的依赖序。

### 11.2.1 `graph-parse`

判什么：`dev/agent-workflow/graph.yaml` 能否被 PyYAML 解析成一个**非空 mapping**。空文件、只含注释、顶层是列表，都算不通过。

代码：`scripts/ci-pr-gate.mjs:2366-2400`；用 `python3 -c` 读入文件字节（`:2387`），注释 `:2371-2374` 点明与 `dev/agent-workflow/hooks/pre-commit` 用的是同一个解析器。

失败判词（均为 detail 字符串，不是稳定码）：解析器不可用 `YAML parser unavailable`（`:2391`）、解析失败 `does not parse`（`:2397`）、解析成功但不是非空 mapping `parsed but is not a non-empty mapping`（`:2398`）、子进程异常 `could not run (exit …, signal …)`（`:2399`）。解析器缺失被判 fail 而非 skip，是这条腿最容易被误读的一条：没法读的权威状态不能叫绿。

可豁免性：无。这条腿没有任何 `refused` 出口，`--allow-refused graph-parse` 写上去也不会有东西可拒。

依赖序：种群第一条，无前置；它自己失败会挡住 3 号腿的读数面。

### 11.2.2 `kit-home-guard`

判什么：`tests/world-factory` 下每个 `.mjs` 里的 `teamToolPlane` 配置——凡 true-set `agentStateEnabled` 的，必须同时 true-set `testHomeGuard`。这是设计 (c) 的 choke-point 定律：测试世界不能由被测能力自己关掉。

代码：`scripts/ci-pr-gate.mjs:2402-2425`，遍历由 `:2409-2418` 的 walk 完成（跳过 `node_modules` 与点开头目录，按名排序），判定委托给 `checkKitHomeGuard`（`:2420`）。

失败判词：树缺失时 `tests/world-factory is absent; the kit home-guard law cannot be graded on a missing tree`（`:2406`）——缺树是 fail，不是"无对象可判"；有违规时 `${n} kit row-config violation(s): …`（`:2422`）。通过时把扫描面写进 detail：`${n} kit .mjs file(s) scanned`（`:2424`），即判定自带分母。

可豁免性：无。缺树无 `refused` 分支。

依赖序：第 2 位，纯静态读，不需要 `install`；因此它能在一棵未安装的树上先红。

### 11.2.3 `state-freshness`

判什么：两份恢复状态互相一致——`dev/agent-workflow/graph.yaml` 与 `dev/agent-workflow/SESSION_ROUTER_LOG.md`。具体三组事实：`checkStatePointers` 的指针一致性（`:2451`）、声明 sha 的可达性与落后提交数（`:2453-2454`）、以及当期合同的 Q1–Q7 评分（判据定义在 `:248`，腿内入口 `:2486-2496`）。

当期合同的来源有且只有一个入口，顺序写在 `:2480-2483`：显式候选 flag → 指针文件 `dev/engineering/current-authority.json` 在场则**指针即当期** → 指针文件缺席才回落到 legacy `graph.yaml#current_contract` 块。注释同时钉死一条：指针在场但无效**永不**回落到 legacy 路径，非法指针以自己的 `AUTHORITY_POINTER_*` 发现名失败（`scripts/ci-pr-gate.mjs:2484-2485`）。两个当期权威并存是 `TWO_CURRENT_AUTHORITY`，各 gate 点名红。

失败判词面：状态文件缺失 `${what} state file is absent`（`:2443`）；指针/日志/合同发现由被委托检查器以发现码返回，腿把 `findings.join(' ; ')` 原样放进 detail（`:2452`、`:2491`）。通过时 detail 自报四项：指针双向一致、记录连续、sha 可达（含 lag）、合同 ok（`phase_id` / `baseline` / matrix 行数 / drift 路径数）（`:2492-2496`）。

可豁免性：**只有一种**——git 不可用时的 `refused`，理由是 `git-unavailable`（`:2446-2447`）。这是一条设计上的拒绝：状态新鲜度是对 git 评分的，git 没跑就没有判据。要让这次拒绝合法，调用方必须写 `--allow-refused state-freshness`，否则 `applyRefusalPolicy` 把它改写成 fail 并附上该 flag 的提示（`scripts/ci-pr-gate.mjs:691-701`）。

依赖序：第 3 位，需要 1 号腿的树可读；它与 5 号腿分工明确——它只看**最新** heading 与指针，不看历史是否被截断（这正是 5 号腿存在的原因，见 `scripts/check-append-only-log.mjs:6-10` 的实测记录：两次 squash 把 9276 行压成 26 行与 48 行，state-freshness 全绿）。

### 11.2.4 `temporary-markers`

判什么：临时标记的 `(marker, file, kind)` 计数集**等于**提交的基线集。判据本身是集合等式，不是百分比容忍：`scripts/check-temporary-markers.mjs:14-19` 把三条分支写成 `observed == baseline` → pass、`> ` → `MARKER_NEW`、`< ` → `MARKER_STALE_BASELINE`，并明写 "there is deliberately NO percentage tolerance anywhere"。

代码：腿体 `scripts/ci-pr-gate.mjs:2509-2516`，只做两件事——spawn `scripts/check-temporary-markers.mjs`（`scripts/ci-pr-gate.mjs:2510`），把输出交给 `classifyMarkerCensusRun`（`:1889-1936`）。判词的第二次判读全部在后者：token 必须 `verdict=pass`（`:1907`），六个计数字段必须**全部在场**（`markers`/`files`/`occurrences`/`new`/`stale`/`violations`，`:1916-1919`），三个可变计数必须为 `0`（`:1920-1924`），退出码必须为 0（`:1928-1930`）。注释 `:1913-1915` 说明为什么缺席也是 fail：一个省略计数的 `pass` 是"没有测量支撑的主张"。

失败发现码：`MARKER_NEW`（`scripts/check-temporary-markers.mjs:383`）、`MARKER_STALE_BASELINE`（`:395`）、`BASELINE_GROWTH`（`:506`，只在 `--write-baseline` 路径）。门的 detail 面另加一句可执行的解释：出现 `BASELINE_GROWTH` 时附 `--allow-growth="<reason>"` 的出路（`scripts/ci-pr-gate.mjs:1908-1910`），注意这是**写基线**这个动作的闸门，不是本腿的豁免。

可豁免性：无 `refused` 出口；基线缩水也必须走显式编辑，永不遗忘（`scripts/check-temporary-markers.mjs:18-19`）。

依赖序：第 4 位，读 git index（`scripts/check-temporary-markers.mjs:653` 的 `git ls-files`），不需要 `install`；`eb3-governance` 与它无重叠——后者判的是 CI 层种群，它判的是词汇残留。

### 11.2.5 `append-only-log`

判什么：`dev/agent-workflow/SESSION_ROUTER_LOG.md` 的 base 字节必须是 head 字节的**精确前缀**。`scripts/check-append-only-log.mjs:14-17` 把这个判据称为 append-only 最强也最简的表述：每一条历史行都存活、按序、未改写，新条目只追加在后面。

代码：腿体 `scripts/ci-pr-gate.mjs:2431-2438`；判据实现 `scripts/check-append-only-log.mjs:39-59`（`checkAppendOnly`），取 base 的入口 `:69-88`（`checkAppendOnlyLog`，`GITHUB_BASE_REF` 或 `origin/master` 经 `merge-base`，`:71-74`）。

失败判词与码：`LOG_TRUNCATED_OR_REWRITTEN: first divergence at line N; … base line(s) missing or changed`（`scripts/check-append-only-log.mjs:56`）与 `LOG_REORDERED_OR_REWRITTEN at the last base line`（`:57`）；腿把二者并进 detail 并附 base 短 sha、head 行数与 removed 数（`scripts/ci-pr-gate.mjs:2437`）。

可豁免性：**唯一**的 `refused` 理由是 base 不可知——`append-only-base-unknown`（`scripts/ci-pr-gate.mjs:2436`），由 `scripts/check-append-only-log.mjs:76` 与 `:84` 两条 refusal 产生（无可用 base、base 或 head 读不出）。腿的注释 `scripts/ci-pr-gate.mjs:2427-2430` 写明动机：没有 base 的 append-only 主张，正是这条腿要抓的两次截断的形状。CLI 侧该拒绝的退出码是 3（`scripts/check-append-only-log.mjs:95`），与 pass=0 / fail=1 分开。

依赖序：第 5 位，需要真实历史。`pr-gate.yml` 以 `fetch-depth: 0` 检出（`scripts/ci-pr-gate.mjs:2428` 的注释即引用这一事实），所以在合并门上它是可判的；浅克隆上它应当拒绝而不是绿。

### 11.2.6 `install`

判什么：`pnpm install --frozen-lockfile` 成功。锁文件与 manifest 不一致就在这里红，而不是在后续三条腿里以别的形状红。

代码：`scripts/ci-pr-gate.mjs:2518-2527`；带 `--store-dir` 时追加该参数（`:2520`）。

失败判词：无法 spawn `pnpm could not be spawned: …`（`:2522`）；非零退出以 `pnpm install --frozen-lockfile exited N[: on signal S]` 加输出尾部（`:2523-2525`）。

可豁免性：无。安装失败没有任何"本机不可判"的余地。

依赖序：第 6 位，是 7/9/10/11 的前置。7 号腿的注释把这条依赖写成都市传说之外的事实：`eb3-family-definitions` 用 acorn 解析、负控 spawn 检查器，两者都要已安装的树（`scripts/ci-pr-gate.mjs:2537`）。

### 11.2.7 `eb3-governance`

判什么：两件事，按此序。第一，种群——`.github/workflows/ci-integration.yml` 里被真正调用的脚本集合，与本腿声明的 `covered` / `excluded` 必须对齐（`CI_INTEGRATION_GOVERNANCE` 声明在 `scripts/ci-pr-gate.mjs:1955`，`covered` 从 `:1957` 起）。第二，脚本判词——每个 `covered` 脚本必须打印**自己的** verdict token；退出 0 而没有 token 是 fail。注释 `:1950-1953` 把这条写成一句话："it did not crash" is not a verdict。

代码：腿体 `scripts/ci-pr-gate.mjs:2540-2585`；种群判据 `ciIntegrationCoverage`（`:2322-2360`）；判词判读 `gradeInstrumentLine`（`:2290`）与控件商判读 `gradeControlQuotient`（`:2301-2308`）。

失败发现码（种群面，四条，全部来自 `:2322-2360`）：`CI_LAYER_COVERAGE_UNPARSED_RUN`、`CI_LAYER_COVERAGE_UNGRADED`、`CI_LAYER_COVERAGE_STALE`、`CI_LAYER_COVERAGE_ARGS_DRIFT`。workflow 缺失或读不出也是 fail：`… is absent; the coverage law cannot be graded, and a missing population is never a pass`（`scripts/ci-pr-gate.mjs:2543`）与 `an unreadable population is never a pass`（`:2549`）。

控件面的分母被单独评分：`MIN_NEGATIVE_CONTROLS = 38`（`scripts/ci-pr-gate.mjs:2282`），`gradeControlQuotient` 在分子完美但分母 < 38 时仍返回失败理由（`:2304-2305`）——注释 `:1975` 说明原因：删掉负控能保住 37/37 的完美商，所以分母也是判据。

可豁免性：无 `refused` 分支。`excluded` 里的脚本各自带一条审阅者可核对的原因（`scripts/ci-pr-gate.mjs:1952-1953`），这是"排除"的合法形状：具名 + 理由，而不是静默。

依赖序：第 7 位，必须在 `install` 之后；`bin/ci-product` 之外它不出现在任何 `--only` 名单里，因为它判的层（`ci-integration`）与 `ci-product` 是两条工作流。

### 11.2.8 `blueprint-fence`

判什么：blueprint 版本污染的**身份集**相对基线无新增。fence 自己的报告先被解析成门的语汇（`classifyFenceReport`，`scripts/ci-pr-gate.mjs:1320`），然后取 `OFFENDING` / `UNKNOWN` 行做身份集（`:1360`），与基线文件 `dev/agent-workflow/evidence/a4-pr7/ci-gate/blueprint-fence-baseline-606a0be7.txt`（`:158`）比较：新增 = fail，消失 = pass 但要点名。

代码：腿体 `scripts/ci-pr-gate.mjs:2587-2609`；报告分类 `:1320-1376`；基线读取 `:2588`。

失败判词与码：`classifyFenceReport` 的四条规则写在 `:1316-1318`——没有 `RESULT` 行是拒绝、`RESULT not-run` 是拒绝、判词行与自身计数矛盾是失败、对零文件宇宙声明洁净是拒绝；腿只区分 `c.verdict === 'fail'` 一条分支（`:2593`），因此这四条都以 fail 表达，这条腿没有 `refused` 出口。新增路径时 detail 是 `${n} NEW offending path(s) vs <baseline> — …`（`:2601`）。消失路径不红，但 detail 强制点名：`N baseline identity/ies RESOLVED — re-record the fence baseline in the open, not from here`（`:2607`）。通过时的计数面固定四项：dirty 文件/站点、unknown 文件、universe 文件数、基线身份数（`:2597`）。

可豁免性：无。

依赖序：第 8 位，纯读 tracked 文件（`verify-blueprint-version-clean.mjs` 数 tracked 文件），在 `install` 之后执行但无安装依赖；与 10 号腿同属"身份集而非计数"的判据族。

### 11.2.9 `typecheck`

判什么：`pnpm typecheck` 全包干净。detail 里那句括注是这条腿的定位：`tsc is the only leg that sees a bad .test.ts`（`scripts/ci-pr-gate.mjs:2617`）——vitest 不收集的坏测试文件，只有 tsc 会看。

代码：`scripts/ci-pr-gate.mjs:2611-2618`。

失败判词：spawn 失败（`:2614`）、被信号杀死 `pnpm typecheck killed by <signal> — no typecheck, no pass`（`:2615`）、非零退出附 20 行尾部（`:2616`）。信号分支单独存在，因为"被杀死的 tsc"与"tsc 报了错"是两种事实，都不能读成通过。

可豁免性：无。

依赖序：第 9 位，需要 `install`；它是唯一能看见类型层真相的腿，所以其它腿的绿不能替代它。

### 11.2.10 `lint-identities`

判什么：ESLint 的**身份集**相对基线无新增，而不是 `pnpm lint` 的退出码。基线 `dev/agent-workflow/evidence/a4-lint-baseline/lint-identities-0237d487.txt`（`scripts/ci-pr-gate.mjs:156`）。

代码：`scripts/ci-pr-gate.mjs:2620-2637`，调用 `scripts/lint-identities.mjs --diff <baseline>`（`scripts/ci-pr-gate.mjs:2621`）。

失败判词与码：退出 2 是"没跑"——`lint-identities NOT RUN (exit 2) — an ESLint run that produced no parseable JSON has no opinion about identity diffs`（`:2626`）；退出 1 是新增身份，detail 列出前 5 条（`:2629-2631`）；其它非零一律 fail，注释写明 `only 0 = "no new identity" is a pass`（`:2632`）。通过时把常驻条件说出来而不是宣称全绿：`identity diff clean (…) — exit code of pnpm lint is NOT the authority here; the identity set is`（`:2636`），对应注释 `:2633-2635`：`pnpm lint` 在 master 上按裁决就是红的，这条腿问的是"新不新"，不是"红不红"。

可豁免性：无。这里的"没跑"（exit 2）被判 fail，而不是被算作 refused——判据缺席时它选择红。

依赖序：第 10 位，需要 `install`；与 8 号腿共享"身份集"判据形状，两者的基线都是 tracked 文本文件。

### 11.2.11 `artifacts-at-head`

判什么：HEAD 提交里带的安装面产物与 HEAD 自身一致。判词来自被调脚本自己的 token：必须有 `DSH-ARTIFACT-VERDICT` 行且 `script=check-artifacts-at-head`，`verdict` 必须是 `ok`，`drift` 必须是 `0`，退出码必须是 0（`scripts/ci-pr-gate.mjs:2652-2665`）。

代码：`scripts/ci-pr-gate.mjs:2639-2668`；token 行查找 `:2651`；字段解析 `:2655`。

失败判词与码：找不到 token 行 `no DSH-ARTIFACT-VERDICT line with script=check-artifacts-at-head (exit N)`（`:2653`）；`verdict !== 'ok'` 时 `committed install surface verdict=<v> reason=<r>`（`:2658`）；`verdict=ok` 但 `drift` 非 0 时 `the token contradicts itself, so neither can be trusted`（`:2661`）；`verdict=ok` 但退出码非 0 时 `the token and the code disagree`（`:2664`）。三个分支合起来就是一句话：token、字段、退出码三者互相作证，任一不自洽即 fail。

可豁免性：无。

依赖序：第 11 位，需要 `install`（`:2646` 传 `--store-dir`），且必须在 `typecheck` 之后才有意义——它判的是构建产物是否随 HEAD 提交。传参形态是**空格分隔**而非等号：注释 `:2641-2646` 记录该脚本的解析器会对 `--store-dir=…` 抛 `unknown argument` 并在打印任何判词之前死掉，第一次真实运行就踩了这个坑，腿当时的处理是拒绝而不是变绿。

### 11.2.12 `census`

判什么：九根 vitest 种群里"titled red"与"collection-error 文件"的身份集，相对已发布基线无新增。它是唯一默认可选的腿，也是唯一有预检拒绝的腿。

代码：腿体 `scripts/ci-pr-gate.mjs:2670-2869`；预检 `:2676-2696`；捕获循环 `:2708-2748`；并集与计数 `:2750-2777`；负载族重采样 `:2783-2825`；判词拼接 `:2827-2868`；比较器 `compareCensus`（`:1205-1257`）；计数句 `countsSentence`（`:1303-1309`）。

失败判词与码：预检拒绝 `missing-test-use-checkout`（`:2684-2696`）；`--census-json` 指向不存在 `--census-json points at nothing`（`:2705`）；spawn 失败（`:2721`）；**没有写 JSON 报告**是最重的失败——`vitest exited N and wrote no JSON report to …; a census with no report cannot be diffed`（`:2726`），注释 `:2725` 说明退出 1 是预期（22 条已披露红点），报告缺席才是真失败；新增红点 `NEW RED(S) n: …`（`:2848`）；新增 collection 文件 `NEW COLLECTION-ERROR FILE(S) n: …`（`:2849`）；升级 `ESCALATION (a lower red count is NOT a fix here): …`（`:2847`）。判词由 `compareCensus` 给出：`verdict: added.length > 0 ? 'fail' : 'pass'`（`:1245`），即**只有新增让这条腿红**，消失与计数变化都不红。

可豁免性：`refused` 只有预检一条（缺 pristine 宿主检出），理由 `missing-test-use-checkout`。这条拒绝的代价是实测的：`:2676-2683` 记录在无该检出目录的 runner 上跑出 57 个顶着产品名字的失败（38 条 file-level + 19 条具名腿），并且在本地用隐藏该目录的办法逐字复现。合法化路径有二：按 `docs/TEST_METHODS.md` §2 供给宿主，或者写 `--allow-refused census` 让这次检出**大声**声明它没测量。

依赖序：第 12 位，最后一条；需要 `install` 与完整历史，且默认不出现在本地默认运行里（`scripts/ci-pr-gate.mjs:189`）。语义细节见 `11.5`。

---

## 11.3 三处声明必须相等：12 / 11 / `--only`

同一条腿的种群被声明了三次，分布在三个文件里，三次必须一致：

1. `scripts/ci-pr-gate.mjs:167-180` 的 `LEG_ORDER`——12 个名字，规范顺序。
2. `dev/ci/eb3-ci-manifest.json:580-591` 的 `productLegs`——11 个名字，`ci-product` 层（该层 id 在 `:572`）。11 是因为去掉 `census`：该层 `purpose` 写明"every gate leg that does not need the pinned host; the census and the host security suites live in ci-census"（`:575`），`ci-census` 层在 `:650`。
3. `.github/workflows/ci-product.yml:121` 实际传给 `--only` 的那串字面量，同样 11 个名字、同样顺序。

执行者是 `scripts/eb3-ci-required.mjs`，它把这三处当静态事实比对，不需要跑任何腿：

- `checkProductLegs`（`scripts/eb3-ci-required.mjs:1365`）先算期望集：`const expected = gate.filter((l) => l !== 'census')`（`:1374`），即"LEG_ORDER 减去 census"。
- 集合不等或声明内有重复 → `CI_PRODUCT_LEGS_INCOMPLETE`（`:1378`），detail 指名 missing 与 unexpected。
- 期望集读不出 → `CI_PRODUCT_LEGS_UNREADABLE`（`:1371`）。
- 层的工作流里没有任何步骤传 `--only` → `CI_PRODUCT_LEGS_DRIFT`（`:1395`）；传了但与 manifest 的字面量不同 → 同一个 `CI_PRODUCT_LEGS_DRIFT`（`:1400`），比较是**字符串相等**（`String(value) !== wants`，`wants = declared.join(',')` 见 `:1384`），所以顺序也算声明的一部分。

### 执行者用正则读 `LEG_ORDER`，不 import

`readGateLegOrder`（`scripts/eb3-ci-required.mjs:1350-1357`）读的是源码文本：

```js
const m = /const LEG_ORDER = \[([\s\S]*?)\]/.exec(src)
```

然后在捕获到的方括号内容里收集所有单引号或双引号字符串（`:1355`）。这意味着三处声明之间的耦合是**文本耦合**，不是模块耦合。理由写在 `:1342-1349`，并且是一条实测过的取舍：Required summary job 只检出 manifest 与本脚本，**故意**不跑 `pnpm install`（一个上游坏锁文件不该让 Required 上下文变成不可读）；而 `ci-pr-gate.mjs` 在模块加载时拉入整条依赖图，import 它会把一次锁文件事故升级成"Required 无法评分"。

代价是四条可枚举的后果：

第一，**改名要一次改全**。在 `LEG_ORDER` 里加一条腿而不同步 manifest，`CI_PRODUCT_LEGS_INCOMPLETE` 会在 Required 上红（`:1378`）；这是设计意图，`.github/workflows/ci-product.yml:18-20` 的注释把这条写成该层的存在理由之一。

第二，**改变字面形状会让检查降级为"读不出"**。`LEG_ORDER` 若被改成模板字符串、`...` 展开、运行时排序或 `Object.freeze([...])` 之外的构造，正则要么不匹配（返回 `null` → `CI_PRODUCT_LEGS_UNREADABLE`，`scripts/eb3-ci-required.mjs:1371`），要么只读到构造过程里的部分字面量。读不出是发现，不是通过：`gate === null` 时直接 `continue` 到下一个层，同时已经 `add` 了一条发现（`scripts/eb3-ci-required.mjs:1369-1372`）。

第三，**注释里的引号会被当成腿名**。正则只认 `'` 与 `"`，不认 `//` 与 `/* */`（`:1355` 的字符类 `/'([^']+)'|"([^"]+)"/g`）。在数组体内写一条含引号的注释，那个词会进入 `gate` 列表，从而让 `expected` 多出一个永远对不上的名字——症状是 `CI_PRODUCT_LEGS_INCOMPLETE` 报 `unexpected <那个词>`。

第四，**`--only` 也必须被解析**。`.github/workflows/ci-product.yml` 的 gate 调用是一条管道（`node … | tee …`），不是简单命令，所以集合比较之外还需要一条只读字面量的规则（`scripts/eb3-ci-required.mjs:1385-1388` 的注释说明为什么这样够用）；管道是否真的执行了门、是否吞掉了状态，由腿级评分另判，不由这条规则判。

顺带一条与相等性无关但同源的事实：`ci-product.yml` 用 `--only` 而不是 `--allow-refused census`，理由写在 `.github/workflows/ci-product.yml:13-17`——旧层跑整个门再声明 census 拒绝，等于让"任何 skip 即失败"这条定律在本地层被自己豁免掉；`--only` 让该层按名字声明它跑什么，census 由 `ci-census` 层无 `--allow-refused` 无 `--skip` 地跑（`.github/workflows/ci-product.yml:21-23`），Required 需要两层都绿。

---

## 11.4 判定语言：`DSH-CI-LEG` 与 `DSH-CI-VERDICT`

### 两个 token 的形状

每条腿一行：`DSH-CI-LEG leg=… verdict=… seconds=… detail=…`，由 `legLine`（`scripts/ci-pr-gate.mjs:194-197`）拼出，规则是字段扁平化——空白压成单空格、截断到 400 字符（`:195`）。注释 `:193` 的措辞是判据而非风格："a verdict channel nobody can grep is decoration"。

整轮一行：`DSH-CI-VERDICT <verdict> pass=… fail=… skip=… skipped=… legs=… refused=… refusedlegs=…`，由 `finalToken`（`scripts/ci-pr-gate.mjs:199-214`）拼出。七个字段的分工：`pass`/`fail`/`skip` 是计数；`skipped` 是被跳过的腿名列表或 `none`（`:202`）；`legs` 是本次种群的腿数（`:203`）；`refused` 是计数、`refusedlegs` 是名单或 `none`（`:204-205`）。名单而非仅计数是刻意的：一个"有 1 条拒绝"的总结无法回答是哪条腿没测。

### 三条 fail-closed 定律

**缺 token 即 fail，不是"没跑"**。这是文件头的第一条装载规则（`scripts/ci-pr-gate.mjs:42-45`），由 `--self-test` 钉死：`no final token ⇒ fail, never not-run`（`:3526`）。同一条自检还钉了两个方向：完整通过的 transcript 通过（`:3527`），而丢了腿行的 transcript 失败——`a transcript that lost a leg line fails (the run stopped mid-leg)`（`:3529`）；一个 `pass` token 压着一条 `verdict=fail` 的腿行也失败（`:3530`）。

**`skip` ≠ `refused`**。两者都意味着"这次没测"，但含义与合法化方式完全不同：

| 通道词 | 含义 | 谁决定 | 合法化 |
| --- | --- | --- | --- |
| `skip` | 本次种群**不含**这条腿（默认可选） | 调用方的 `--only` / 缺省 opt-in | 无需 flag；detail 必须点名启用它的 flag |
| `refused` | 在本次检出的**无法判**这条腿 | 腿自己的预检 | 必须 `--allow-refused <leg>` |

`skip` 的机制在 `OPTIONAL_BY_DEFAULT`（`scripts/ci-pr-gate.mjs:189`）与跳过分支（`:3166-3177`）：默认运行时 census 打印 `verdict=skip` 并在 detail 里给出启用它的 flag。`refused` 的机制在 `applyRefusalPolicy`（`:691-701`）：未声明的拒绝被改写成 `fail`，detail 前置一段自解释的提示 `(undeclared refusal — the instrument could not grade this checkout; if that is intended, declare it: --allow-refused <leg>)`。注释 `:209-213` 给出这条政策的理由：凌晨三点的未声明"这里测不了"与静默跳过无法区分。

**`--allow-refused <leg>` 是唯一的合法豁免**。它不是"忽略这条腿"的开关，而是"我声明这次检出没有判据"的开关，并且声明会留在判词里：被允许的拒绝计入 `refused=` 与 `refusedlegs=`（`:3211-3212`）。`--full` 下的第三条定律是：任何 `skip` 都是失败——退出码 `counts.fail > 0 || (opts.full && counts.skip > 0) ? 1 : 0`（`:3248`）。这也解释了为何 `--only` 在 `ci-product` 层是必须的：`--full` 让 skip 变红，而 census 默认 skip，所以该层必须把 census 从种群中**移出**而不是让它 skip——`const wanted = opts.only ?? LEG_ORDER`（`:3139`）。

### `checkTranscript` 的角色

`checkTranscript(text)`（`scripts/ci-pr-gate.mjs:1385-1452`）是对一份**已存文本**的第二次判读，判的是 transcript 自身是否自洽，而不是重跑。它的分类集就是判词语言的语法错误表：`ok`、`missing-token`、`duplicate-token`、`truncated`、`undeclared-refusal`、`token-legs-disagree`、`red-run`（`:1385-1452` 的分支覆盖这七类）。CLI 入口 `--check-transcript`（`:3071-3075`）打印 `DSH-CI-TRANSCRIPT-CHECK`。

它在 CI 里的位置是"always()"：`.github/workflows/ci-product.yml:126-129` 在 gate 步骤之后无条件重判 `$RUNNER_TEMP/gate-run.txt`，而 `.github/workflows/pr-gate.yml:254-258` 做同一件事。理由是这一步与 gate 步骤的成败无关——门崩了、管道吞了状态、输出被截断，正好是重判最有价值的三种情形。

transcript 的写入还有一个反向要求：被回显的失败输出**永远不能**自己开始一个 token。`ECHO_MARK = '| '`（`scripts/ci-pr-gate.mjs:758`）给每一行回显加前缀，注释 `:754-757` 说明原因：`checkTranscript` 会以 `^DSH-CI-LEG` / `^DSH-CI-VERDICT` 为锚点重数行，所以回显行必须以非锚点字符开头；两个方向都由 `--self-test` 钉住。回显只挑值得进 transcript 的行（`ECHO_PATTERN = /FORENSIC|MEASURED/`，`:760`），并有三个硬上限：200 行触发、300 行封顶、24,000 字节封顶（`:762-764`）。transcript 的文件名由 `transcriptFileName`（`:774-776`）规范化——腿标签里那个冒号加斜杠曾让整条腿抛 `ENOENT`，因为 `--transcript-dir` 只有 CI 传（`:766-773`）。

`.github/workflows/ci-product.yml:131-139` 把 `gate-run.txt` 与整个 `gate-transcripts/` 目录作为 artifact 上传，`if-no-files-found: warn`：判词可读性是证据链的一部分，而不是调试便利。

---

## 11.5 census 腿的语义：两次捕获、身份集与计数

### 两次捕获，按并集判

`--census-captures N` 让同一批根捕获 N 次（`scripts/ci-pr-gate.mjs:3028` 的帮助文本：`capture the census N times (plan A1.2.1 wants 2 before a NEW baseline)`；解析在 `:2917`，合法化在 `:2950`）。默认 `censusCaptures: 1`（`:2880`）。

两次捕获不是"取第一次、第二次当脚注"，而是**并集**：`const currentIds = [...new Set(reports.flatMap((r) => r.ids))].sort()`（`:2756`），注释 `:2751-2755` 给出理由——红点出现一次就是发生过；基线自己的负载纪律说计数随负载移动、而身份集才是要守的东西，所以保守方向是并集；只在一次捕获里出现的族红要走重采样协议，而不是因为第二个进程跑得不一样就消失。

CI 里的两处调用形态不同，且都合法：`pr-gate.yml` 用 `--full`，并在同一串参数里写 `--census-captures 2` 与 `--allow-refused census`（`.github/workflows/pr-gate.yml:240-242`）——"跑两次，宿主不可用则大声声明拒绝"；`ci-product` 用 `--only` 把这腿移出种群，`ci-census` 真跑九根（`.github/workflows/ci-product.yml:21-23`）。

两次捕获是否一致，会原样写进 detail：`capturesAgree` 三个取值——`single capture`、`N captures, identical identity sets`、`N captures, identity sets DIFFER — graded as the union, so a red seen once is a red`（`scripts/ci-pr-gate.mjs:2767-2771`）。这句话是给读者的判定依据：不一致不是失败，但必须被看见，并且判定方向已经定死。

### 身份集与计数：两个不同的判据

身份集进 `compareCensus`（`scripts/ci-pr-gate.mjs:1205`），产出六个可直接引用的量：`added`、`resolved`、`newReds`（`TEST ` 前缀，`:1238`）、`newCollections`（`FILE ` 前缀且不是升级，`:1239`）、`escalations`（`:1226-1237`）、`setIdentical`（`added` 与 `resolved` 都为空，`:1242`）。判词只看 `added`：`added.length > 0 ? 'fail' : 'pass'`（`:1245`）。

计数只作为语境，而且必须附带它自己的断言。`countsSentence`（`:1303-1309`）在两处给出方向相反的句子：集合没动时是 `COUNTS MOVED, SET DID NOT — …; the counts are context and the identity set is the verdict`（`:1307`），集合也动了时是 `COUNTS ALSO MOVED (…) — and the identity set moved too, so the set, not the counts, is what this verdict is drawn from`（`:1308`）。注释 `:1259-1267` 记录第一版为什么错：它只要计数不同就说"计数动了、集合没动"，而负控 D（让一条红点消失进 collection error）抓到了它在集合**确实**变化且同一行已点名升级的情况下仍说这句话——一句自相矛盾的判词比不说话的判词更糟。

具体到"计数动了、集合没动"这个必须能说出口的句子，它的存在理由是 `:2762-2765` 的注释：一条腿**消失**（比如掉进 collection error）同样会降低计数，所以句子只在计数与基线文档自报的数不同时打印，而"下降是不是好消息"由升级规则决定，不由计数决定。

### 升级：下降不是修复

`compareCensus` 的升级规则（`:1213-1237`）：对某个文件，如果基线里的 titled red 全部消失、而同一个文件新增了一条 collection-error 身份，那么这不是修复而是升级——那条腿不再被报告了。基线文档自己就写着这句话（`:1213-1215` 引用 `a red that resolves into one of these is an ESCALATION, not a fix`），而它印在基线文件的 collection-error 小节标题里（`scripts/ci-pr-gate.mjs:3277` 的自检样例即该标题原文）。

### 负载族：重采样、公布速率

若新增红点全部落在基线**披露**的负载族里，走重采样：`--resample N`，N ≥ 3（`scripts/ci-pr-gate.mjs:2899` 默认 3，`:2975` 强制 ≥3，理由写"the published baseline rule"），每个贡献过红点的文件都被重采样——不是脚本挑一个（`:2795-2796` 的注释）。任一文件有一次非绿，红点保留（`:2811`）。全部绿也只是"样本不是属性"：detail 明写 `even 3/3 green is a sample and not a property: the family stays disclosed debt, never a known-green one`（`:2816-2817`）。族内与族外同时有新增时，族外的照旧失败：`NO TOLERANCE FOR THE OTHERS`（`:2789-2792`）。

### 基线与侧车

基线是 `dev/agent-workflow/evidence/a4-pr7/population-baseline/nine-root-u7-1-old-reds.md`（`scripts/ci-pr-gate.mjs:157`），解析成两部分：titled red 身份与 collection-error 文件（`:3272-3278` 的自检样例给出两节标题），加上文档自报的总数（`declaredTotals`，`:1140`）与从散文里读出的负载族（`loadFamilies`，`:1141`）。自检把当前基线文档的总数钉成 626 文件 / 7936 腿（`:3309-3310`）——这个数字是**基线文档自己的声明**，不是本文档的测量。

比较结果写到侧车（sidecar）`census-comparison-<stamp>-<pid>.json`（`:2844`），落在 tracked 的 `dev/agent-workflow/evidence/a4-pr7/ci-gate/scratch`（`CENSUS_SIDECAR_REL`，`:1292`），而原始捕获落到 gitignored 的 `.artifacts/census`（`CENSUS_CAPTURE_REL`，`:1293`；路径构造 `:1295-1297`）。这个分家的代价是实测的：`PR #396` 曾把九个 32 MB 的原始捕获判进 tracked 目录（`:1287-1288` 的注释），此后唯一的护栏是文件名规则而不是散文规则。侧车被 detail 按名引用（`:2854`），理由是"一个说'某处有个 JSON'的 transcript，三次运行之后没人能核对"（`:2852-2853`）。

---

## 11.6 证据边界：1 MiB、截止日、原始捕获命名

### 三条机械规则

`scripts/eb3-evidence-guard.mjs` 是这条边界的机械执行者，常量与判据集中在文件头：

- `BOUND_BYTES = 1024 * 1024`（`scripts/eb3-evidence-guard.mjs:95`）——单文件判据是 1 MiB，注释 `:33-38` 记录实测：超限的 blob 恰好**一个**（`RELOCATED-MANIFEST.tsv`，4.2 MB），次大的都在 1 MiB 以下。
- `GRANDFATHER_BEFORE = '2026-11-27T00:00:00Z'`（`:100`）——在该时刻之前提交的一切证据被视为祖父集；实现为 `git rev-list -1 --before=<instant> HEAD`（`:129`），实测 cutoff commit 与 A1 cut 的 10,253 个新增证据文件继续保留（`:52-54`）。
- `RAW_CAPTURE = /^census-\d{8}T\d{6}Z-\d+-\d+\.json$/`（`:102`）——原始捕获的 basename 语法：`census-<YYYYMMDD>T<HHMMSS>Z-<pid>-<n>.json`，与 `censusCapturePath` 生成的形状一一对应（`scripts/ci-pr-gate.mjs:1295-1297`）。重采样文件另有一式 `resample-*.json`（`:88`）。

三条规则对应四个发现码：`EVIDENCE_RAW_CAPTURE`（大于 1 MiB 判定之外的名称拒绝，`scripts/eb3-evidence-guard.mjs:231`）、`EVIDENCE_VERBATIM_ARTIFACT`（`.jsonl` / `.ndjson` / `model-calls*.json` / `.vitest.json` / `vitest-*.json` 等批量机器输出，`:241`，注释 `:49` 明写这不是体积豁免、allowlist 不能洗白它）、`EVIDENCE_OVERSIZED`（`> BOUND_BYTES` 且未在 `dev/ci/evidence-large-allowlist.json` 具名带理由，`scripts/eb3-evidence-guard.mjs:244-245`）、`EVIDENCE_ALLOWLIST_INVALID`（allowlist 不可解析、schema 不对、条目缺 path 或 reason，`:142`/`:145`/`:150`）。退出码三档：`0` 无发现、`1` 有发现、`2` 仪器错误（`:272`、`:283`）。

规则的时间边界是**只作用于 cutoff 之后新增的文件**：`git diff --diff-filter=A` 取新增（`:150`），fresh 仓库无 cutoff commit 时所有新增都被覆盖——fail-closed，而不是 fail-open（`:165-169`）。同属判定法还有一条不写在脚本里：**只凭摘要或截图不能判 PASS**——摘要是证据的索引，不是证据本体；摘要/截图与被测面之间出现差异点时，差异点必须转成最小补测列表逐条补测，而不是用「看起来一致」结案（`docs/plans/memo/alpha5-sandbox-first-20261101/TRANSITION-PLAN.md:42`）。

### `RELOCATED-MANIFEST.tsv` 的角色

`dev/agent-workflow/evidence/RELOCATED-MANIFEST.tsv` 是文档引用的**赎回面**（redemption surface）。文档检查器扫描 tracked 文档里的 repo-relative 路径引用，一个路径若能解析就在树里解析，否则要求在清单里被登记：

- 清单路径常量 `RELOCATED_MANIFEST_REL = 'dev/agent-workflow/evidence/RELOCATED-MANIFEST.tsv'`（`scripts/doc-checks.mjs:153`）。
- 清单读取 `:178`（逐行、按 TSV）。
- 解析失败时的发现码 `CITED_PATH_MISSING`（`scripts/doc-checks.mjs:217`），detail 明确区分三种状态：既不在树里、也不在清单里——`a design/evidence citation a cold clone cannot open`（`:218`）。

因此这份清单同时承担两个相反的角色：它是文件搬迁后"引用仍然可核对"的唯一通道（`scripts/doc-checks.mjs:143` 的注释把 resolve 规则写成"树里存在，或在 `RELOCATED-MANIFEST.tsv` 里被列出"），也是证据守卫里唯一超限的既有 blob（`scripts/eb3-evidence-guard.mjs:33-38`）——`docs/TEST_METHODS.md:100` 把这条体积政策写成机械规则，并点名三条拒绝（`EVIDENCE_OVERSIZED` / `EVIDENCE_RAW_CAPTURE` / `EVIDENCE_VERBATIM_ARTIFACT`）与祖父条款。

它与判定的关系是间接但硬性的：一份引用了不存在路径的设计文档，在"冷克隆读不开"这个意义上是一条**无法被核对的判词**；清单让这类引用有一个具名的、可审阅的登记处，而不是让检查器闭嘴。

---

证据边界还有第二条体积界：审查与差异读取上界 64 MiB，超界即 `DIFF_UNREADABLE`。
该失败是 fail-loud：不截断后假装读完。它与本节的 1 MiB 证据界是同族两条，不互相替代。
（`docs/contracts/engineering-baseline/README.md:45-54`）

## 11.7 验收等级与四值判定

### C1 / C2 / C3 的定义点

三个词的**唯一**定义点在术语表：`docs/glossary.md:19`（C-EB-0009）。

- C1 = branch-local build/unit proof（分支内构建/单元证明）。
- C2 = real assembly（真实 Host mount + 外部效应）for a candidate（候选的真装配）。
- C3 = release-截面 verification on a pinned source set（钉定源集上的发布截面验证）。

同一行还给出禁止用法与两条不可推导律：禁止把 `"tested"` 当单一未分化的词；**C1 永不推出 C2**，分支内的 C2 也永不推出 merged-head 的 C2（`docs/glossary.md:19` 第四列）。C2 所指的真实装配落到哪两条真实执行路径、这两条路径为何只能拒绝而不放行，见[第 27 篇](27-execution-plane.md) §6。

术语的写法修正点在 `docs/terminology.md:17`：中文写法固定为"分支内构建证明 / 真装配验证 / 发布截面验证"，首选写法就是 `C1 / C2 / C3`，禁止写成"已测""测过"。该文件第 4 列是机器读的列（`docs/terminology.md:7-13` 的 machine-read contract），所以那一列只放裸 token：这是一个**无条件禁令**的落点，而不是风格偏好。

### 三个词在 `docs/TEST_METHODS.md` 里的实际状态

`docs/TEST_METHODS.md` 全文出现 `C1` 一次、`C2` 四次、`C3` **零次**，并且没有一处把三者定义为验收等级：

- `docs/TEST_METHODS.md:134` 用"22 条 C1"指代 `tests/world-factory/host-sandbox-assets.test.mjs` 的 22 条供给纪律测试——这是借用了 C1 的字形，含义是"分支内单元证明"，但没有定义 C1。
- `docs/TEST_METHODS.md:199-206` 用 `CANDIDATE-C2` 作为记录类别名（与 `DEV-LIVE` 并列的启动授权类别），这是把 C2 用作一个**类别标签**，同样没有定义等级阶梯。

结论是一条可核对的边界：验收等级的词源是 `docs/glossary.md:19` 与 `docs/terminology.md:17`，不是 `docs/TEST_METHODS.md`；后者只在两处借形。此外这三个词在术语表里被标为 `proposed-not-ratified`——`docs/glossary.md:29-30` 明确 C-EB-0009 … C-EB-0013 由 Engineering Baseline 引入、在获批之前处于该状态。这条状态本身就是判定的一部分：引用 C1/C2/C3 时引用的是一个**已定义但未批准**的等级词，而不是一条已裁决的度量。

### 四值判定：PASS / FAIL / UNKNOWN / REFUSED

设计层的判定语汇是四值，`UNKNOWN` 与 `REFUSED` 都**不是** `PASS`：

| 值 | 含义 | 机械对应 |
| --- | --- | --- |
| `PASS` | 在本次种群上被这些腿判过且全绿 | `finalToken` 首个词 `pass`（`scripts/ci-pr-gate.mjs:199-201`） |
| `FAIL` | 至少一条腿红了 | `finalToken` 首个词 `fail`，退出码 1（`:3248`） |
| `UNKNOWN` | 没有测量存在（未跑/不可判） | 通道词 `skip` 或 `refused`；缺 token 亦归此（`:42-45`） |
| `REFUSED` | 仪器声明本次检出无判据，且被声明 | `refused=N refusedlegs=…`（`:204-205`） |

`UNKNOWN` 的语义由 `docs/glossary.md:23`（C-EB-0013）钉死：`NOT_VERIFIED` / `REFUSED` / `ENV_BLOCK` / `SKIP` 是诚实的非通过判定，既不同于 PASS，也互不相同，**没有任何一个可以被报告成绿**。门自己的通道词只有四个——`pass` / `fail` / `skip` / `refused`（`scripts/ci-pr-gate.mjs:199-214`、`:3166-3177`）——它是这套设计语汇的机械实现：`skip` 与 `refused` 都把结论推出 PASS 之外，而 `--full` 下令 `skip` 直接变成失败（`:3248`）。

三个容易被混用的边界，各自的机械证据：

1. **UNKNOWN 不等于 PASS**：缺 `DSH-CI-VERDICT` 判 fail（`:42-45`），而不是判"未运行"。
2. **UNKNOWN 不等于 FAIL 的反面**：`refused` 在未声明时被改写成 fail（`:691-701`），所以"没判"只有在被大声声明时才是一个不同于 fail 的值。
3. **计数为零不等于 PASS**：`verdict=pass legs=3` 却少了一条腿行的记录在 `--self-test` 里被当成失败样本（`:3529` 的"丢了腿行"用例），因为腿行数与 `legs=` 对不上的通过无法回答"判了什么"。

---

矩阵等级是封闭枚举（`DONE` / `LIVE-CONFIRMED` / `ENFORCE-PARTIAL` / `PROBE-GATED` / `WIRED` / `BOUNDED-DEFER` 等），不得自定义新值。
`V@B` 与等级正交；Q7 source-drift 只校验「等级由证据源生成」，不校验等级高低。
（`docs/plans/active/alpha5-tool-io-governance/TOOL-CAPABILITY-MATRIX-9b2.md:9-14`）

green preflight 表示的是「计划诚实且完整」，不是「行为被验证」。
矩阵任何等级不得引用 preflight PASS 作为行为证据；PASS 的效力只是「允许花一次启动」的许可。
（`docs/plans/active/alpha5-sandbox-first/TOOL-ACCEPTANCE-MATRIX.md:321-335`）

## 11.8 标记门：8 家族 / 3 类 / 10 控件 / 基线机制 / 豁免

### 8 个家族、3 个种类

家族表 `FAMILIES` 在 `scripts/check-temporary-markers.mjs:66-107`，八个 id（2026-12-08 照录源码）：`vNext`、`a5sf`、`p4t6`、`ute`、`PD-NN`、`RNNN`、`round nnn`、`trial.n`。每个家族两个正则：`token` 判路径段，`content` 判文本行（`:59-62` 说明两者都刻意收窄，不匹配 `compute`、`execute` 这类普通英文或随机十六进制）。

三个种类 `KINDS = ['path', 'identifier', 'prose']`（`scripts/check-temporary-markers.mjs:109`）。种类不改变通过与否（三者都被基线化），改变的是消息与日期豁免（`:63-65`）。`kindOf`（`:147`）决定一次内容命中算 identifier 还是 prose；`PROSE_GATED = new Set(['vNext', 'a5sf', 'p4t6'])`（`:117`，2026-12-08 照录）限定哪些家族的 prose 形态本身是被禁的残留，其余家族的散文形态按考古处理（`:113-116`）。

### 判据是集合等式，没有百分比

`(marker, file, kind)` 三元组逐项比较（`scripts/check-temporary-markers.mjs:365-409`）：`observed > baseline` 记 `MARKER_NEW`，`observed < baseline` 记 `MARKER_STALE_BASELINE`，两者都进 `violations`。文件头 `:14-19` 把三条分支与结论写在一起，并明写 "A shrinking set is still an explicit, reviewable edit to the baseline — never an amnesia. There is deliberately NO percentage tolerance anywhere."

### 基线机制：`--write-baseline` 与 `--allow-growth`

基线文件 `dev/engineering/vocabulary-baseline.json`（`DEFAULT_BASELINE`，`scripts/check-temporary-markers.mjs:55`）是 `schema_version: 1`（`:56`）的 JSON，含 8 个标记家族与逐文件计数，`generated_from` 记生成时的树；文件数、出现次数与 `growth_waivers` 条数都随每次重生成变化，本卷不复制这些数字，唯一取值 = `node scripts/check-temporary-markers.mjs` 的 `DSH-MARKERS-VERDICT` 行。

写基线的动作自带闸门：`--write-baseline` 会拒绝任何计数**增加**，退出 1 并打印 `BASELINE_GROWTH`（`scripts/check-temporary-markers.mjs:424`、`:497`、`:506`）；要承认增长必须用 `--allow-growth="<why>"`，此时理由与 ISO 日期被写入基线的 `growth_waivers`（`:425-426`、`:518-519`、`:307`）。缩水永不需要这个 flag（`:426`）。提示语把这件事说成一句可执行的话：`re-run with --allow-growth="<why this growth is legitimate>" so the reason and <today> are recorded in dev/engineering/vocabulary-baseline.json (growth_waivers) and in the verdict`（`:501-502`）。

当前 `growth_waivers` 的条数与日期以 `dev/engineering/vocabulary-baseline.json` 现值为准（本卷不复写，见上段；取样的 2026-12-08 基线是 6 条），各条都写明"这是真实路径/外部开关名，不是新临时词汇"；其中第一条明确是**控件自身**的产物：`NEG-5/POS-5 growth controls add a5sf fixture literals that exist only inside throwaway mkdtemp fixtures`。这条记录本身是判据的一部分：一个测试负控引入的字面量如果不在基线里，标记门会红；把它记成 waiver 并说明来源，是让"控件必须能失败"与"树里不许有新标记"两条定律共存的唯一办法。

门侧对这行判词的二次判读是 `classifyMarkerCensusRun`（`scripts/ci-pr-gate.mjs:1889-1936`）：六个计数字段必须全在（`:1916`）、`new`/`stale`/`violations` 必须为 0（`:1920-1924`）、退出码必须与 token 一致（`:1928-1930`，注释 `:1925-1927` 特别处理 `code === null` 的被信号杀死场景，因为 `Number(null) === 0`）。

### 10 个自检控件

`--self-test`（`scripts/check-temporary-markers.mjs:427`）跑 10 个控件，5 正 5 负，逐条打印 `CONTROL <name> expected=… observed=… OK|FAILED`（`:640`）：

| 控件 | 期望 | 证明什么 |
| --- | --- | --- |
| `POS-1` | `exit0:pass` | 干净 fixture 通过基线（`:665`） |
| `POS-2` | `exit0:pass` | 带日期的历史散文行被允许（`:698`） |
| `POS-3` | `exit0:pass` | 历史路径即便携带新标记也仍豁免（`:706`） |
| `POS-4` | `exit0:pass` | `package.json` 的 `version` 字段豁免（`scripts/check-temporary-markers.mjs:713`） |
| `POS-5` | `exit0:pass` | 缩水通过；带理由的增长被记录（`:742`） |
| `NEG-1` | `exit1:MARKER_NEW` | 新路径里的新标记失败（`:670`） |
| `NEG-2` | `exit1:MARKER_STALE_BASELINE` | 登记了但盘上已不存在失败（`:678`） |
| `NEG-3` | `exit1:MARKER_NEW` | 豁免的 memo **路径**里带新 identifier 仍失败（`:686`） |
| `NEG-4` | `exit1:MARKER_NEW` | 同一豁免文件的版本字段之外仍失败（`:723`） |
| `NEG-5` | `exit1:BASELINE_GROWTH` | 无 `--allow-growth` 的增长被写基线拒绝（`:733`） |

控件面最后一行是 `DSH-MARKERS-CONTROLS-VERDICT`（`scripts/check-temporary-markers.mjs:415`、`:770`），字段含 `controls` / `failed` / `passed`。仪器错误时打印 `controls=0 failed=1 passed=0`（`:793`）——零控件跑过不是"全过"。

### 5 类豁免 + 1 条日期通道

豁免是**数据**，写在 `scripts/check-temporary-markers.mjs` 文件头 `:21-29`，实现分散但可定位：

| 类 | 豁免面 | 实现 |
| --- | --- | --- |
| (a) | `isHistorical(rel)`：只追加日志、证据、finished/paused 计划、references | `scripts/doc-checks.mjs:56-75`，`HISTORICAL_PREFIXES` 共 11 条 |
| (b) | `docs/plans/memo/**`：**只**跳过路径扫描，内容仍被门控 | `scripts/check-temporary-markers.mjs:122-123` |
| (c) | `packages/*/dist/**`：生成的镜像整块跳过，src 仍被门控 | `:125-126` |
| (d) | `package.json` 的 `version` **字段**：行内局部跳过，不是整文件 | `:28` 的 doctrine |
| (e) | 已记入提交基线的条目 | 基线本身（`scripts/check-temporary-markers.mjs:365-409` 的比较面） |

`isHistorical` 是从 `scripts/doc-checks.mjs` **复用**而不是重实现的（`scripts/check-temporary-markers.mjs:51` 对同目录 `doc-checks.mjs` 的 import），文件头 `:22-23` 明写这一点：豁免名单只有一个来源，标记门不维护自己的副本。

第六条不是豁免而是**日期通道**：带 ISO 或点分日期的散文行、以及 `>` 引用的快照行，其 prose 出现不计数，但同一行上的 identifier 仍计数（`scripts/check-temporary-markers.mjs:31-33`，实现 `isDatedLine` 在 `:128-130`，正则 `DATED` 在 `:120`）。例外条款只对散文开口，不对标识符开口——这是让"dated historical statements 被允许"与"新 id 不许走私"共存的那条缝。

---

## 证据边界

本文件的事实来源限于 2026-12-09 当前树上的以下文件（编纂起点快照 `d3f5e9a47`，代码面此后已移动），逐条按 `path:line` 引用，未引用任何未读文件：

- `scripts/ci-pr-gate.mjs`（4014 行）：`LEG_ORDER`、`OPTIONAL_BY_DEFAULT`、`legLine`、`finalToken`、`applyRefusalPolicy`、`ECHO_MARK` 与三档上限、`transcriptFileName`、`parsePopulationBaseline`、`compareCensus`、`countsSentence`、`classifyFenceReport`、`checkTranscript`、`classifyMarkerCensusRun`、`CI_INTEGRATION_GOVERNANCE`、`ciIntegrationCoverage`、`gradeInstrumentLine`、`gradeControlQuotient`、`MIN_NEGATIVE_CONTROLS`、十二条腿体、`parseArgs` 与 `--self-test`。
- `scripts/eb3-ci-required.mjs`：`readGateLegOrder`、`checkProductLegs` 与三个 `CI_PRODUCT_LEGS_*` 发现码。
- `scripts/check-temporary-markers.mjs`（808 行）：家族表、`KINDS`、`PROSE_GATED`、比较器、基线写入门、`growth_waivers`、10 个控件。
- `scripts/eb3-evidence-guard.mjs`（284 行）：`BOUND_BYTES`、`GRANDFATHER_BEFORE`、`RAW_CAPTURE`、`VERBATIM_ARTIFACT`、四个发现码与三档退出码。
- `scripts/check-append-only-log.mjs`（96 行）：前缀判据、两条 refusal、退出码 3。
- `scripts/doc-checks.mjs`（732 行）：`PROPOSAL_PREFIXES`、`HISTORICAL_PREFIXES`、`isHistorical`、`RELOCATED_MANIFEST_REL`、`CITED_PATH_MISSING`。
- `dev/ci/eb3-ci-manifest.json`（1018 行）：`ci-product` 层（`productLegs` 11 条）、`ci-census` 层。
- `.github/workflows/ci-product.yml`（153 行）与 `.github/workflows/pr-gate.yml`：`--only` 字面量、transcript 三步、`--full`。
- `docs/glossary.md`（30 行）与 `docs/terminology.md`（35 行）：C-EB-0009 / C-EB-0013 与写法修正。
- `docs/TEST_METHODS.md`（445 行）：证据体积政策 `:100`、`C1`/`C2`/`C3` 出现次数（2 / 4 / 0）与两处借形 `:134`、`:199-206`。
- `dev/engineering/vocabulary-baseline.json`：8 家族与逐文件计数的 JSON（文件数 / 出现次数 / `growth_waivers` 条数以 `node scripts/check-temporary-markers.mjs` 的 `DSH-MARKERS-VERDICT` 行为准，见 `docs/design/CANON.md:60`）。

未主张的事，逐条列出以免被读成已验证：

1. **没有跑门**。本文件没有执行 `scripts/ci-pr-gate.mjs`、没有跑任何一条腿、没有跑 `--self-test`、没有跑 `--write-baseline`。所有判词与发现码都来自源码文本，而不是来自一次运行的输出。
2. **候选总数 626 文件 / 7936 腿是基线文档的自报值**，由 `scripts/ci-pr-gate.mjs:3309-3310` 的自检钉住该文档；它不是本次测量，也不代表当前树的真实种群。
3. **12 / 11 的相等是按源码字面量核对的**，核对方法是逐项比对三处声明（`LEG_ORDER` 12 条、manifest `productLegs` 11 条、`.github/workflows/ci-product.yml:121` 的 `--only` 串），没有通过运行 `scripts/eb3-ci-required.mjs` 来确认它当次为绿。
4. **C1/C2/C3 的 `proposed-not-ratified` 状态照录 `docs/glossary.md:29-30`**，本文件不裁决该状态是否应当改变。
5. **`RELOCATED-MANIFEST.tsv` 未被逐行读取**。本文件只断言它在文档检查器里是路径引用的第二解析面（`scripts/doc-checks.mjs:153`、`:178`、`:217`），以及在证据守卫里是唯一超过 1 MiB 的既有 blob（`scripts/eb3-evidence-guard.mjs:33-38`）；清单条目内容不在本文档的引用范围内。
6. **`census` 的 9 根、~100 s 墙钟、57 条假红等数字**分别来自源码注释（`scripts/ci-pr-gate.mjs:2676-2683`、`:182-188`），是原作者记录的实测值，不是本次复测值。

---

## 附录：自查补入的裁决（2026-12-09）

本篇正文没有为下列在册裁决单设一节；为避免「`04-decision-register.md` 有、正文无」，按台账逐条补入，每条给裁决句与原出处，取代关系的完整记录仍在 `04` 的对应行。

- **T4 #10**（2026-11-11，owner）：同类缺陷——证明 / 读取绑错对象或时点、标签在机制缺席时继续存活——一律要求 typed 拒绝 + RED→GREEN defect pin，不接受一次性修补（`dev/agent-workflow/SESSION_ROUTER_LOG.md:8243`、`:8244`）。
- **T11 #8**（2026-11，测试协议）：同一原因连续失败 3 次必须升级，不得继续重试（`docs/TEST_METHODS.md` §10.4）。
- **T11 #10**（2026-08-31，lead）：审计严重度三分——S0 = STOP-SHIP、S1 = MUST-FIX BEFORE P9、S2 = FOLLOW-UP / HARDENING（`docs/plans/finished/DSH_Agent_Team_vNext_G8_Major_Issue_Audit_Report_20260831.md:251-307`、`:2907-2967`）。
- **T11 #19**（2026-11-20，owner）：冻结实施合同的每条断言必须带四类标记之一（`[OWNER-DECIDED]` / `[PROPOSED-BY-MEMO]` / `[MEASURED]` / `[UNKNOWN]`），F1–F6 为冻结项，合同消耗但不替代 design authority（`docs/plans/memo/ute-g1-20261120/README.md` §0）。
- **T11 #20**（2026-11-14，lead）：`packages/**` 新增文件必须在 booking（如 `packages/testkit/test/p4t6-bookings/tinf-m2.json`）中登记文件数，否则 `p4t6-session-event-scan` 门禁红（`docs/plans/memo/tinf-m2-oracle-20261114/README.md:20-22`、`:135`）。

## 附录三：历史裁决补录（2026-12-10 第二轮）

本轮是把历史文档里**已在计划/日志/登记中裁决、但设计集无落点或陈述相反**的生产级条目按同一格式补入。每条仍是三件套。

- **十二腿全部 host-free，宿主树扫描器不在合并门内**。**当前裁决**：十二腿合并门**全部 host-free**——任何一条腿都不得要求一棵 pristine 宿主树；因此「宿主树零改动」的机器面（`scripts/verify-zero-core.mjs`）**不在**合并门里，也不在 CI manifest 里，它的强制面是 `scripts/devex.mjs` 的 security profile（自检 + 9 包全量判定 + 登记表）。这条缺口是**已知且被写下来的**，不是遗漏：把它升成一条门禁腿需要 CI 侧提供 pristine 宿主树，那会直接破坏「十二腿全部 host-free」这个前提。**出处/依据**：`dev/agent-workflow/SESSION_ROUTER_LOG.md:14170`（逐字记录该事实与同 head 的实测结果）；同向登记见 `docs/design/10-constraints.md:502`（§5.3）与 `docs/design/30-host-seams.md` §3.4。**被取代版本**：无——这条此前只活在 `10` 的索引层与执行日志里，本篇逐腿表看不到，于是「十二腿全绿」会被读成「宿主树零改动也被门禁覆盖了」。

## 附录 G 对应性补充（2026-12-10）

本附录收录「原始设计文档 → 中心集」段落级核查中判为无落点、且裁定为应补的语义，逐条给当前裁决、出处与被取代记录；条目编号 G.n 在本篇内连续，与正文冲突时以正文为准（本附录只补空缺，不改写已有结论）。

### G.1 UI/布局类验收的判据是真实浏览器渲染加逐图视觉结论
当前裁决：UI/布局类断言只有在真实浏览器里把页面渲染起来、截图、并对每张关键截图逐图取得视觉判读结论之后才算通过验收；jsdom、React Testing Library 与 DOM 单测全绿不构成 UI 修复的证据，静态的样式推理同样不构成证据。

浏览器或视觉判读手段无法完成真实验收时，该轮结论必须写成 `ENV_RENDER_GAP` 且判定为不可合并，同时记录精确的失败原因；浏览器缺席不得被悄悄替换成 jsdom 之后继续报绿。

截图是这一步的证据载体而不是结论本身：把一组截图直接读成通过，仍属于「只凭截图不能判 PASS」，判定只能由逐图视觉结论给出。

出处：docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:36-40, docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:445-447, docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:1045-1049, docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:481-482
被取代：无
覆盖：50#7, 50#128, 50#285, 50#286

### G.2 UI 证据的来源优先级与缺陷关闭条件
当前裁决：UI/布局类判定的证据优先级固定为真实页面高于 jsdom/RTL 高于静态推理，三者给出不同结论时一律以真实页面为准，并按真实页面继续修复。

UI 缺陷只有在截图验收通过之后才可关闭；截图验收未闭合的修复不算完成，即使对应的单测已经全绿。

出处：docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:1051-1057, docs/plans/finished/PR27_PR28_supplemental_fix_and_real_ui_validation.md:1045-1047
被取代：无
覆盖：50#288, 50#289

### G.3 每条证明必须成对给出绿断言与定向变异
当前裁决：每一条「证明」必须成对交付——一条必须为绿的断言，加上一个能让同一条断言转红的定向变异；只给断言不配变异的条目只记为 claim，不记为测试。

验收矩阵逐条引用该条对应的变异名，作为「这条断言确实能失败」的机器可读证据；一条断言在变异下仍为绿，说明这条断言没有测到它声称的东西。

出处：docs/plans/memo/ute-p0-20261121/04-SEAMS.md:47-50, docs/plans/memo/ute-p0-20261121/04-SEAMS.md:59-65
被取代：无
覆盖：206#11

### G.4 PASS 证据必须绑定最终被测 commit
当前裁决：PASS 证据必须绑定最终被测 commit——证据记录里的 worktreeHead 必须等于被最终测试的那一个 commit，且被测工作树的 porcelain 输出必须为空；dirty 工作树或旧 HEAD 上取得的结果一律不作证据。

证据缺少这层绑定时不判 PASS，按未测量处理；测试结束之后又产生提交的，该次测试证据对被提交的 commit 不成立。

出处：docs/plans/finished/PR35_final_closeout_fix_guide.md:301-319, docs/plans/finished/PR35_final_closeout_fix_guide.md:323-348
被取代：无
覆盖：54#90

### G.5 持续性架构适应度门：每次合并续跑，每条断言自带植入反例
当前裁决：G4 与 S5 的每次合并都必须续跑架构适应度测试集，任一条适应度断言失败即该门为红；该门是持续义务，一次演示通过不等于持续通过。

每条适应度断言必须配一个可检测的植入反例作为自证，只检查目录结构或代码行数不足以证明架构边界，代码行数只作趋势指标、不作硬阈值。

适应度测试集至少覆盖四件事：受保护的中心产品源集合在任何新 Family 的 PR 里零 Family 驱动 diff（有变化必须由独立审查的中心接口变更 PR 解释，不得混入 Family PR）；中心对具体工具名、Family ID、Provider 名的特判与直接依赖一经新增即失败；具名 Bridge 不得新增独立的授权、Grant 消费或审批状态（Bridge 只转换机制，不成为第二套 Kernel）；Manifest 与生成产物做确定性重建与 source digest 比对，手工维护的中心工具名单不得作为运行授权来源。

出处：docs/plans/memo/unified-baseline-alpha5-20261025/u6/center-assembly-architecture.md:236-247
被取代：无
覆盖：187#57

### G.6 `G4-CORE-PASS / BRIDGE-BLOCKED` 是一个受限放行态，不是完整通过
当前裁决：`G4-CORE-PASS / BRIDGE-BLOCKED` 指 ARC-A、ARC-B 与共同安全原语均已通过、而某个具名 Bridge 因明确的宿主 seam 缺口被正式阻断；它只放行不依赖该 Bridge 的工具族在受限范围内继续，不解锁 CA-03，也不解锁完整 S5 发布。

完整 `G4-PASS` 须 ARC-A/B/D 通过，且至少一个真实具名 Bridge 正向接入成功并留下证据；在此之前所有必交 Bridge 未解决或未获明确范围变更时，G5 与 Alpha.5 发布保持 BLOCKED。

桥缺口只影响局部功能时必须列明被阻断的工具、能力、Scope、替代路径与重新开启条件，「用户已知晓」不能替代证据；缺口若影响共同身份可信度、授权原语、body 前拒绝或 Grant 一次性消费，则属 CORE BLOCKER，不得以 `G4-CORE-PASS` 通过，也不得借对局部 Bridge 的裁决绕过安全核心证明。

出处：docs/plans/memo/unified-baseline-alpha5-20261025/u6/center-assembly-architecture.md:249-255
被取代：无
覆盖：187#61
