# r181-trial40 —— `v0.3.0-trial.40` 六世界舰队的证据

## 这是什么

六个**干净重装**的 `0.3.0-trial.40` 世界（rc.2 三个、rc.5 三个），
由六名互不通气的测试员按 `WORLD-AGENT-BRIEF.md` 分头把产品用坏一遍。
结论、逐项判定、UNKNOWN 清单都在 `SUMMARY.md`；每个世界自己的叙述在 `worlds/<world>/REPORT.md`。

- `SUMMARY.md` —— 汇总（含唯一的产品缺陷 4.1 与两处驱动/预期偏差）
- `WORLD-AGENT-BRIEF.md` —— 发给测试员的原始简报（铁律、分项、交付格式）
- `worlds/<world>/REPORT.md` —— 六份一手报告，未改写
- `remedy/*.json` —— 六次补救话端到端驱动的 `00-RESULT.json`（A×3、B×3，逐项 PASS/FAIL 在内）
- `drivers/check-remedy-180.sh` —— **修好之后**的驱动（见下节）
- `provision-status.txt` —— 六世界安装的返回码（全 rc=0）
- `void-gate-run.md` —— 同一天那次红的门禁为什么作废（不能只记通过的）

## 驱动里那处必须记账的错

变体 B 的第 13 项检查原本写的是：

```python
checks['boot3_restored_home_keeps_its_rows'] = rows3.strip() == '2,3,2'
```

`2,3,2` 是**一次偶然**：上一轮驱动跑在全新世界上，先建一个队，行数正好是 2/3/2。
这一轮的世界已经建过四个队，真实行数是 `6,11,6`（w1）、`8,13,6`（w5）、`5,9,5`（w3），
于是"把保留的副本还原回去、行数一行不少"这件**做对了**的事被判成失败。
变体 A 不受影响（它不比对行数），所以只有两次 B 跑出 `ok=False`。

修法（4 行，语义从"常量"改成"这个世界的基线"）：

1. BOOT-1 之后立刻 `rows1=$(rows)`；
2. 判官调用多传一个 `"$rows1"`；
3. `sys.argv[1:11]` 多收一个；
4. `checks[...] = rows3.strip() == rows1.strip()`。

改完在 `r181-w3` 上重跑变体 B：**15/15 PASS**（行数 `5,9,5` 前后一致），
并顺手补上了 w3 本来 UNKNOWN 的 J 项。`drivers/check-remedy-180.sh` 就是修好的版本。

## 复现一世界（不要在同一 worktree 里并发跑门禁）

```
cd .worktrees/vnext-a1-cut
bash .artifacts/r169/provision-world.sh --world r181-x1 --host rc5 --port 13097 --tag v0.3.0-trial.40 --force
bash .artifacts/r169/boot-r181-x1.sh                      # 起宿主，按日志里的 URL
bash .artifacts/r179/check-remedy-180.sh r181-x1 tests/deepseek-harness-next 13097 B .artifacts/r181/fleet/evidence
```

代理是坏的：任何 `pnpm` / `git` / `gh` 命令前加
`env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy -u NODE_USE_ENV_PROXY`。

## 边界

证据只到"宿主控制台文本 + HTTP 响应字节 + 耐久域 JSON"。
**真实浏览器 GUI 本轮从未打开**，所以不能从这批证据里得出任何"GUI 好了"的结论。
