# Round 190 安装偏差记账（DEVIATION）

## 一句话

本轮两个测试世界**不是**从 `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.46` 装的，
而是从**本地 git 裸镜像的同一个 tag** 装的。原因是这台机器出网到 GitHub 不通。装出来的**代码字节相同**。

## 证据链：为什么不影响"装的是 tag 的字节"这个结论

1. tag `v0.3.0-trial.46` 在本地 worktree 解析到 `86bda6711e966dfbf0110b168a926f4ec4e76c37`（annotated tag peel）。
2. 裸镜像由 `git clone --bare --no-local . .artifacts/r190/mirror.git` 从**同一个仓库**生成，
   镜像内 `git rev-parse 'v0.3.0-trial.46^{}'` = `86bda6711e966dfbf0110b168a926f4ec4e76c37`（同一个 commit）。
   注意 `--no-local`：不是硬链接拷贝，pnpm 拿到的是镜像自己解包出来的对象。
3. 安装 spec = `git+file://<worktree>/.artifacts/r190/mirror.git#v0.3.0-trial.46`；
   每个世界的 `profiles/web/package.json` 里该依赖就写着这个 spec（**这是偏差，公开可见**）。
4. 世界内安装结果自证：
   - `node_modules/dsh-agent-team/package.json` → `"version": "0.3.0-trial.46"`；
   - `packages/runtime/dist/packages/runtime/admission/errors.js` 含 `TEAM_RUNTIME_OPERATION_FAILED`（1 处）；
   - `packages/runtime/dist/packages/remote/src/handlers/dispatch.js` 含同串（1 处）；
   - `packages/client/composition-shim/client-bundle.js` 含同串（1 处）；
   - `packages/runtime/dist/packages/runtime/admission/gate.js` 含 `case ACTIVATION_ERROR_CODES.OPERATION_FAILED`（1 处）。

   逐世界实测值见 `fleet/evidence/r190-w1/REPORT.md` / `r190-w2/REPORT.md` 的 C0 段。

## 为什么不用别的路径

- `github:` spec：`git ls-remote` 与 `curl https://github.com` 均超时（直连与代理皆不通，代理 7897 已死）。
- `file:/path/to/dir`（目录直装）：pnpm 会把工作树**符号链接/拷贝**进 profile，装出来的不是"隔离的 tag 字节"，
  而且工作树里有未提交改动时会把脏字节装进去——比本地镜像更不可信。
- 第一次尝试用了 `/tmp/dsh-mirror.git`，`/tmp` 被清理导致 `git ls-remote` 报 not a git repository；
  镜像现改放在工作区内 `.artifacts/r190/mirror.git`（gitignored），可复现。

## 结论边界

- 可以说：**安装出来的字节 = tag `v0.3.0-trial.46` 的 git 树字节**，通过本地 git 传输。
- 不能说：**从 GitHub 远端安装验证通过**。远端可达性、`github:` codeload 打包路径、远端 tag 可见性，本轮**都没有验证**。
  这一条留到网络恢复后补测（补测项已写进 `docs/TRIAL-GUIDE.md` 的 round 190 段）。
