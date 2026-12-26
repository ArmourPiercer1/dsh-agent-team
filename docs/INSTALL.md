# 安装 Team 和 Session Guard

[English](INSTALL.en.md) | 中文

[当前状态](STATUS.md)列出了已发布版本和正在验收的版本。本页适用于 v0.4.0。你可以在隔离环境里试用已发布的标签，也可以从源码构建。

## 选择产品

- 需要 Leader 分派任务、团队面板和集中审批，选择 `dsh-agent-team`。安装后按[第一次创建团队](user/team.md)操作。
- 需要用工作区策略限制单个普通会话，选择 `dsh-session-guard`。安装后按[受限会话指南](user/index.md)操作。
- 两款产品都需要时，分别安装即可，顺序不限。创建会话时只选一种预设。安装后已有普通会话的权限保持原样。

## 准备环境

使用 Linux x64 和 DSH 0.3.0-rc.1。其他版本的[宿主能力](developer/host-support.md)不同。使用前确认所选后端可用。默认使用 Landlock。显式选用 bwrap 时，系统需要安装 bubblewrap，并允许创建所需的命名空间。环境不满足策略要求时，受限操作会停止，不会自动换后端。

**旧版团队、会话和授权不迁移。** 停止旧实例和任务并保留原数据。已知合法 v0.3.6 旧 Team 数据可以留在原 `DSH_HOME`：新版使用独立的 `dsh-team-v040` 数据域，旧数据只读保留；旧 Team 会话只可在宿主中查看历史，禁止新的模型步骤、原生/Team 工具、后台恢复或继承旧授权，团队标签显示不兼容说明并可新建团队；历史团队按新旧分组，旧团队标记为已归档。独立且符合当前 v3–v9 规范的蓝图文件仍可新建团队，旧版保存的蓝图快照、权限和审批永不接续。旧版与新版插件不能同时运行。

未知、损坏、链接、不完整或与新版混合的旧数据不宣称已归档：保留原文件，改用独立空 `DSH_HOME` 和空工作区。首次试用也建议使用独立空环境。配置测试用模型时，避免使用生产凭据。

## 从试用标签安装

在[远端标签](https://github.com/ArmourPiercer1/dsh-agent-team/tags)中看到 `v0.4.0-alpha.12` 后，即可从该标签安装。使用已安装的 rc.1 命令行，令 `DSH_CLI` 指向它的 JavaScript 入口。独立试用时令 `DSH_HOME` 指向单独的空目录；升级已停止的已知 v0.3.6 旧环境时，可以先保留该目录并把 `DSH_HOME` 指向原 Home（不要同时运行旧版）。以下步骤不需要开发依赖或本地编译。

**直接使用 GitHub 地址安装（推荐）。** 在 DSH 插件页填写 GitHub 地址，或在新终端运行以下命令。安装从源码归档中获取运行时与包源文件，不下载测试、文档、脚本或历史证据。先准备独立的 `DSH_HOME`：

```sh
trial_home=$(mktemp -d) && export DSH_HOME="$trial_home"
printf '%s\n' "${trial_home:?}"
# 原地升级已停止的已知 v0.3.6 旧环境时改为：
# export DSH_HOME=/absolute/path/to/existing-dsh-home
```

只安装 Team：

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --ignore-scripts \
  'github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.12'
```

只安装 Session Guard：

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --ignore-scripts \
  'github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.12&path:/packages/session-guard'
```

两款都装时，先固定 `DSH_HOME` 再分别运行两条命令，顺序不限。

**离线或需要核对摘要时使用预发布附件。** 从[预发布附件](https://github.com/ArmourPiercer1/dsh-agent-team/releases/tag/v0.4.0-alpha.12)下载所需产品的 `.tgz` 和 `SHA256SUMS`，在下载目录运行 `sha256sum --check --ignore-missing SHA256SUMS`，确认所选文件显示 OK。保留安装包，在试用实例的插件页输入它的绝对路径，或在新终端把 `ARCHIVE` 设为安装包绝对路径后运行：

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --offline --ignore-scripts "${ARCHIVE:?}"
```

请记下打印的目录，后续在同一终端启动 Web；重启时继续使用这个目录。安装后先在[小任务](user/team.md)中验证分工和审批，或在[受限会话](user/index.md)中核对读写范围。

## 无界面 profile

Team 也可以在 `--profile headless` 中加载。该 profile 没有 Web 路由、`webServer` 或 `deviceHub`；Team 的包补丁只为它激活补充的工作区服务，插件随 profile 启动并登记 `dsh-team-v040` 预设，不等待 HTTP 就绪。普通无界面会话保留宿主 `skill` 工具；Team 成员只看到预设作用域内的技能工具。没有 Web 所有者界面时，普通无界面会话还会获得 `team_owner` 工具：它以与 Web 所有者相同的权限登记工作区、创建和管理团队、向 Leader 或指定成员投递消息并等待回复。该工具仅在无 Web 的 headless profile 中注册，不对 Team 成员、Web 或 SDK profile 暴露；详见[在无界面模式下使用 Team](user/team.md#在无界面模式下使用-team)。一次性 `dsh headless` 运行器仍不能接管已记录团队预设的会话。

如从 GitHub 安装，把上面的 `--profile web` 换成 `--profile headless`：

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile headless add --ignore-scripts \
  'github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.12'
```

## 外部插件工具

Team 只使用已安装插件中经蓝图 v9 `externalTools` 登记的工具。创建团队时保存每个可用外部工具的定义身份；之后安装的新插件不会加入既有团队，工具定义变化会拒绝并要求升级蓝图和启动新团队，卸载提供插件后团队继续运行但隐藏该工具。受控 `fs` 工具的 `source` 必须指向已安装的插件模块，Team 在成员作用域加载它并只暴露登记工具名；`none` 工具不加载模块，按宿主原路径执行。当前版本外部工具只支持 `allow`/`deny` 与 `fs`（文件/Web）控制，`ask`、`subprocess`、`pty` 以类型化错误拒绝。Team 不校验工具实现，也不保证声明链外的效果。蓝图版本见[蓝图版本](BLUEPRINT-VERSIONS.md)。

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

## 同 Home 升级、目录不兼容与切回

**已知合法 v0.3.6 旧 Team 数据**（`storages/team_domain.json` 单文件或 `storages/team_domain/` 逐记录目录，`team_domain` 版本 2）可以保留在原 `DSH_HOME` 升级：先停止旧 DSH 和旧插件、确认任务已结束，再安装并启用 alpha.12。新版不读取旧权限/审批/任务，只在独立数据域保存新团队；旧 Team 会话在宿主中可看历史、团队标签显示“此团队由旧版 Team 创建”的说明，但不能继续新的模型步骤、工具执行、后台恢复或继承旧授权。重启后新版团队恢复，旧团队保持归档，旧文件字节不变。旧版插件和 alpha.12 不能同时运行；切回先停止 alpha.12，再由旧版打开原环境。两边的新写入不互通。

单文件 `storages/team_domain.json` 的只读读取上限为 64 MiB，逐记录和单个记录文件仍为 4 MiB；超过上限时保留原文件并拒绝接管，启动诊断包含实际大小、上限与恢复建议。

**未知、损坏、不完整、链接、混合或初始化中断的旧数据**，以及出现 `TEAM_STORAGE_FAILED`、旧入口缓存或 `composition-shim/index.js` 缺失提示时，不要声称已归档或安全升级。先停止使用该目录的 DSH，保留原目录和文件；为 alpha.12 改用独立空 `DSH_HOME` 重新安装。下面的命令适用于从 DSH 仓库运行的 Web 实例：在原来的终端、仓库和数据目录下单独卸载 Team，再按原命令重启，普通工作区仍可用；保留旧数据。

```sh
pnpm dsh plugin --profile web remove dsh-agent-team
```

不要尝试清空、改名、降级或合并原数据。单文件或目录旧数据损坏时，只能恢复原备份/原版本再读取，或改用独立空环境验证新版；alpha.12 不会猜测旧会话身份，也不会用拦截所有普通会话代替识别。
