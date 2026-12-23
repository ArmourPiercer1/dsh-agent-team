# 安装 Team 和 Session Guard

[English](INSTALL.en.md) | 中文

[当前状态](STATUS.md)列出了已发布版本和正在验收的版本。本页适用于 v0.4.0。你可以在隔离环境里试用已发布的标签，也可以从源码构建。

## 选择产品

- 需要 Leader 分派任务、团队面板和集中审批，选择 `dsh-agent-team`。安装后按[第一次创建团队](user/team.md)操作。
- 需要用工作区策略限制单个普通会话，选择 `dsh-session-guard`。安装后按[受限会话指南](user/index.md)操作。
- 两款产品都需要时，分别安装即可，顺序不限。创建会话时只选一种预设。安装后已有普通会话的权限保持原样。

## 准备环境

使用 Linux x64 和 DSH 0.3.0-rc.1。其他版本的[宿主能力](developer/host-support.md)不同。使用前确认所选后端可用。默认使用 Landlock。显式选用 bwrap 时，系统需要安装 bubblewrap，并允许创建所需的命名空间。环境不满足策略要求时，受限操作会停止，不会自动换后端。

**旧版团队、会话和授权不迁移。** 先停止旧实例和任务，保留原数据。为新版准备独立的空 `DSH_HOME` 和空工作区。配置测试用模型时，避免使用生产凭据。

## 从试用标签安装

在[远端标签](https://github.com/ArmourPiercer1/dsh-agent-team/tags)中看到 `v0.4.0-alpha.6` 后，即可从该标签安装。使用已安装的 rc.1 命令行，令 `DSH_CLI` 指向它的 JavaScript 入口，`DSH_HOME` 指向单独的空目录。以下步骤不需要开发依赖或本地编译。

优先从[预发布附件](https://github.com/ArmourPiercer1/dsh-agent-team/releases/tag/v0.4.0-alpha.6)下载对应的 `.tgz` 和 `SHA256SUMS`，在下载目录运行 `sha256sum --check --ignore-missing SHA256SUMS`，确认所选文件显示 OK。保留安装包，在试用实例的插件页输入它的绝对路径。也可以在新终端中将 `ARCHIVE` 设为安装包绝对路径，运行下面的命令。请记下打印的目录，后续在同一终端启动 Web，重启时继续使用这个目录。

```sh
trial_home=$(mktemp -d) && export DSH_HOME="$trial_home"
printf '%s\n' "${trial_home:?}"
DSH_HOME="${trial_home:?}" node "${DSH_CLI:?}" plugin --profile web add --offline --ignore-scripts "${ARCHIVE:?}"
```

只用团队功能时，在 DSH 插件页添加 `github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.6`，或者用命令行安装。

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --ignore-scripts \
  'github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.6'
```

需要限制普通会话时，单独安装 Session Guard。仓库根目录对应 Team。以下命令从同一标签提取 Session Guard 的清单和已构建文件。请在临时目录中运行。

```sh
set -eu
tag=v0.4.0-alpha.6
cache=$(mktemp -d)
git -C "$cache" init -q
git -C "$cache" fetch --depth=1 https://github.com/ArmourPiercer1/dsh-agent-team.git "refs/tags/$tag:refs/tags/$tag"
test "$(git -C "$cache" cat-file -t "refs/tags/$tag")" = tag
git -C "$cache" archive --format=tar.gz --prefix=package/ --output="$cache/guard.tgz" \
  "$tag:packages/session-guard" package.json dist
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --offline --ignore-scripts "$cache/guard.tgz"
```

安装后保留本地安装包，使用同一 `DSH_HOME` 启动 Web 配置。先在[小任务](user/team.md)中验证分工和审批，或在[受限会话](user/index.md)中核对读写范围。

## 从源码构建并安装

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

如果你刚在旧环境中换装新版，发现启用时找不到 `composition-shim/index.js`，或重启时报 `TEAM_STORAGE_FAILED`，先停止使用这个目录的 DSH。下面的命令适用于从 DSH 仓库运行的 Web 实例。在原来的终端、仓库和数据目录下，单独卸载 Team，然后按原命令重启。保留 `storages/team_domain.json`。

```sh
pnpm dsh plugin --profile web remove dsh-agent-team
```

alpha.6 沿用旧入口兼容与旧目录保护，能在旧入口被缓存时加载新版。只检测到旧版团队数据时，普通工作区仍可用，点击“新建团队”会显示换目录的提示，旧任务不会接续。看到旧版、未知、混合或初始化中断的提示时，保留原目录，换用新的空目录重新安装。不要尝试清空、改名、降级或合并原数据。切回时先停新版并确认任务已结束，再用旧版打开它自己的原环境。两边的新写入互不相通。
