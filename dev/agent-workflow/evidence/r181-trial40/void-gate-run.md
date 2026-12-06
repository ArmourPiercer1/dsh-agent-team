# 一次必须记账的**作废**门禁运行（round 181，同日）

写下来是为了不让「10/10 通过」这句话缺一块：本次尝试里有一次门禁是**红的**。

## 事实

- 文件 `.artifacts/r179/gates/gate-588399643-r4.log`，同一个 head `588399643`。
- 结果：`DSH-CI-VERDICT fail pass=8 fail=2 legs=10 seconds=3867.9`。
- 红的两个 leg：

1. `artifacts-at-head`（2554.4 s，verdict=not-run reason=install）
   detail 里是 **580+ 条** `could not be checked against minimumReleaseAge (GET https://registry.npmjs.org/…: fetch failed)`。
2. `census`（1281 s）——`NEW RED(S) 1: packages/testkit/test/a4p7-merge-gate.test.ts::A4-PR7 §7.6`，
   同时计数从基线 626/7936 掉到 618f/7591l。

## 为什么判它作废（而不是判它「说明产品有问题」）

- 同一个 head `588399643` 之后跑的那次（`gate-588399643-r5.log`）**PASS 10/10，301.5 s**，
  `artifacts-at-head` 15.6 s `HEAD carries its own build`；
  证据提交 `abbbabe17` 的门禁（`gate-abbbabe17.log`）**PASS 10/10，310.5 s**，同 leg 16.5 s。
- r4 里 `install` leg 只要 5.4 s（暖 store + frozen-lockfile 不需要 registry 元数据），
  而 `artifacts-at-head` 会在 scratch worktree 里做一次**要 registry 元数据**的安装——
  正好撞上本机那个**已死**的本地代理（`HTTP_PROXY/HTTPS_PROXY=127.0.0.1:7897` + `NODE_USE_ENV_PROXY=1`）。
  580 条 `fetch failed` 就是它，不是网络抖动。
- 同一个代理还把那个 scratch worktree 里 `a4p7-merge-gate` 驱动的真实命令安装打挂，
  于是它成了「新的红」；计数一起掉了 8 个文件，也和 scratch 树装不全吻合。

## 结论与纪律

- r4 = **环境（死代理）造成的 void run**，不作为产品结论，也不作为「通过」的记录。
- 这一轮的对外数字只用 r5（301.5 s）与 `abbbabe17`（310.5 s）两次。
- 纪律：门禁、`pnpm install`、`git push`、`gh` 一律
  `env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy -u NODE_USE_ENV_PROXY`。
- 附带纪律复述：同一 worktree 内门禁**不得**与别的构建/测试并行（r4 与 r5 时间上有重叠，
  这本身也足以使它不可采信；两条独立理由指向同一结论）。
