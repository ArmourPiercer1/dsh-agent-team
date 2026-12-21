# 安装 Team 和 Session Guard

[English](INSTALL.en.md) | 中文

[当前状态](STATUS.md)列出了已发布版本和正在验收的版本。本页适用于 v0.4.0。你可以从本地构建产物安装到隔离环境里试用。

## 选择产品

- 需要 Leader 分派任务、团队面板和集中审批，选择 `dsh-agent-team`。安装后按[第一次创建团队](user/team.md)操作。
- 需要用工作区策略限制单个普通会话，选择 `dsh-session-guard`。安装后按[受限会话指南](user/index.md)操作。
- 两款产品都需要时，分别安装即可，顺序不限。创建会话时只选一种预设。安装后已有普通会话的权限保持原样。

## 准备环境

使用 Linux x64 和 DSH 0.3.0-rc.1。其他版本的[宿主能力](developer/host-support.md)不同。使用前确认所选后端可用。默认使用 Landlock。显式选用 bwrap 时，系统需要安装 bubblewrap，并允许创建所需的命名空间。环境不满足策略要求时，受限操作会停止，不会自动换后端。

**旧版团队、会话和授权不迁移。** 先停止旧实例和任务，保留原数据。为新版准备独立的空 `DSH_HOME` 和空工作区。配置测试用模型时，避免使用生产凭据。

## 构建并安装

从干净检出构建需要 Node 24.22.3、pnpm 11.7.0、`/usr/bin/gcc` 和静态链接所需的 C 库与 `libutil`。在仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
```

在输出中查找选定产品的 `archive`。它是 `.artifacts/v040/packages/` 下的本地 `.tgz`。将下列命令的 `DSH_CLI` 设为该版本 DSH 的 JavaScript 命令行入口，`ARCHIVE` 设为安装包绝对路径，`DSH_HOME` 设为新版专用目录。两款都装时，更换 `ARCHIVE` 再运行一次。

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --offline --ignore-scripts "${ARCHIVE:?}"
```

使用同一个 `DSH_HOME` 启动 DSH 的 web 配置，在插件页确认所选产品已启用。Team 应显示“新建团队”，Session Guard 应在新建会话时提供“受限会话”。没有看到对应入口时，先核对运行目录、配置和插件启用状态。

## 目录不兼容或需要切回

看到旧版、未知、混合或初始化中断的提示时，保留原目录，换用新的空目录重新安装。不要尝试清空、改名、降级或合并原数据。切回时先停新版并确认任务已结束，再用旧版打开它自己的原环境。两边的新写入互不相通。
