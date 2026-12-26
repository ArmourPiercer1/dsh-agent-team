# Install Team and Session Guard

English | [中文](INSTALL.md)

Check [project status](STATUS.md) for released versions and versions under review. This guide covers v0.4.0 and supports installation from a published tag or a local build in an isolated profile.

## Choose a product

- Choose `dsh-agent-team` for a Leader who delegates tasks, a Team dashboard and shared approvals. See [Create your first team](user/team.en.md).
- Choose `dsh-session-guard` for a workspace policy that restricts an ordinary session. See [Start a restricted session](user/index.en.md).
- Install both in either order if you need both. Pick one preset per new session. Existing ordinary sessions retain their permissions.

## Prepare the environment

Use Linux x64 and DSH 0.3.0-rc.1. Other versions have different [host capabilities](developer/host-support.md). Check your backend before you start. Landlock is the default. If you select bwrap, install bubblewrap and allow the required namespaces. A restricted operation stops if the backend cannot enforce the policy. The product never switches backends automatically.

**Old teams, sessions and grants are not migrated.** Stop the previous instance and its tasks and keep its data. Recognized valid v0.3.6 Team data may remain in the same `DSH_HOME`: the new version uses its own `dsh-team-v040` data domain and leaves old files read-only. Old Team sessions retain host history but cannot start new model steps, run native or Team tools, resume background work or inherit old grants. The Team tab explains the incompatibility and offers a new-team action; history groups new and archived legacy teams. Standalone v3-v9 blueprints can still create new teams; stored old snapshots, permissions and approvals never carry over. Never run the old and new plugins together.

Unknown, corrupt, linked, incomplete or mixed old data is not claimed to be archived: preserve it and use a separate empty `DSH_HOME` and workspace. A separate empty environment is also the recommended first trial. Keep production credentials out of the test profile.

## Install from a trial tag

Use these steps once `v0.4.0-alpha.12` appears in the [remote tags](https://github.com/ArmourPiercer1/dsh-agent-team/tags). Set `DSH_CLI` to the JavaScript entry point of your installed rc.1 CLI. For an isolated trial, point `DSH_HOME` to a separate empty directory. To upgrade a stopped recognized v0.3.6 environment, keep that directory and point `DSH_HOME` to the existing home instead (never run both versions together). You can install either product without development dependencies or a local build.

**Install directly from GitHub (recommended).** Enter the GitHub address on the DSH plugin page or run these commands in a fresh terminal. The install fetches runtime and package source files from the source archive; tests, docs, scripts and historical evidence are not downloaded. Prepare a separate `DSH_HOME`:

```sh
trial_home=$(mktemp -d) && export DSH_HOME="$trial_home"
printf '%s\n' "${trial_home:?}"
# For an in-place upgrade of stopped recognized v0.3.6 data instead:
# export DSH_HOME=/absolute/path/to/existing-dsh-home
```

Install Team only:

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --ignore-scripts \
  'github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.12'
```

Install Session Guard only:

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --ignore-scripts \
  'github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.12&path:/packages/session-guard'
```

To install both, fix `DSH_HOME` once and run both commands in either order.

**Use release assets for offline use or checksum verification.** Get the needed product `.tgz` and `SHA256SUMS` from the [prerelease](https://github.com/ArmourPiercer1/dsh-agent-team/releases/tag/v0.4.0-alpha.12), run `sha256sum --check --ignore-missing SHA256SUMS` in the download directory, and check that your chosen file reports OK. Keep the archive and enter its absolute path on the trial instance's plugin page, or set `ARCHIVE` to that path in a fresh terminal and run:

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --offline --ignore-scripts "${ARCHIVE:?}"
```

Save the printed directory and use it for subsequent Web starts. After installing, try [a small team task](user/team.en.md) to verify delegation and approvals, or check file access in a [restricted session](user/index.en.md).

## Headless profile

Team can also load under `--profile headless`. That profile has no Web route, `webServer`, or `deviceHub`; Team's bundle patch activates its supplementary workspace service only there, and the plugin starts with the profile and registers the `dsh-team-v040` preset without waiting for HTTP. Ordinary headless sessions keep the host `skill` tool; Team members see only the skill tool inside their preset scope. Without a Web owner interface, an ordinary headless session also receives the `team_owner` tool: with the same permissions as a Web owner it registers workspaces, creates and manages Teams, and delivers messages to the Leader or a named member and waits for a reply. The tool is registered only in the no-Web headless profile and is not exposed to Team members or Web/SDK profiles; see [Use Team in a Headless Profile](user/team.en.md#use-team-in-a-headless-profile). The one-shot `dsh headless` runner still cannot adopt sessions recorded with a team preset.

To install from GitHub, replace `--profile web` above with `--profile headless`:

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile headless add --ignore-scripts \
  'github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.12'
```

## External plugin tools

Team uses only tools from installed plugins that are registered through blueprint v9 `externalTools`. Team creation records the definition identity of each available external tool; plugins installed later are not added to an existing team, a changed tool definition is refused and requires a new blueprint and a new team, and removing the providing plugin leaves the team running while hiding that tool. For a controlled `fs` tool, `source` must identify the installed plugin module; Team loads it into the member scope and exposes only the registered tool names. A `none` tool is not loaded by Team and runs through the host path. This release supports only `allow`/`deny` and `fs` (file/Web) control for external tools; `ask`, `subprocess`, and `pty` are refused with typed errors. Team does not verify the tool implementation and does not guarantee effects outside the declared chain. See [Blueprint versions](BLUEPRINT-VERSIONS.md).

## Build and install

To build a clean checkout, use Node 24.22.3, pnpm 11.7.0, `/usr/bin/gcc`, and the C libraries and `libutil` needed for static linking. Run these commands at the repository root.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
```

Find the selected product's `archive` in the output. It points to a local `.tgz` in `.artifacts/v040/packages/`. Set `DSH_CLI` to the JavaScript CLI entry point of this DSH version, `ARCHIVE` to the absolute package path and `DSH_HOME` to the new dedicated directory. To install both, change `ARCHIVE` and run the command again.

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --offline --ignore-scripts "${ARCHIVE:?}"
```

Start the web profile with the same `DSH_HOME`. Check that the selected products are enabled on the Plugins page. Team adds a New Team action. Session Guard offers a Restricted Session preset when you create a session. If an entry is missing, check the active directory, profile and plugin status first.

## Same-home upgrade, directory mismatch and switching back

**Recognized valid v0.3.6 Team data** (`storages/team_domain.json` or the per-record `storages/team_domain/` directory, `team_domain` version 2) may remain in the same `DSH_HOME`: stop the old DSH and plugin and confirm its tasks are stopped, then install and enable alpha.12. The new version never imports old permissions, approvals or jobs; it keeps new teams in its own data domain. Old Team sessions retain readable host history, while the Team tab explains that they were created by the old Team and cannot run new model steps, execute tools, restore background work or inherit old grants. After restart, new teams recover and legacy teams remain archived with old bytes unchanged. The old plugin and alpha.12 must never run together; to switch back, stop alpha.12 first and open the original environment with the old version. New writes from the two versions do not interoperate.

The read limit for a single `storages/team_domain.json` file is 64 MiB; per-record and individual record files remain capped at 4 MiB. Over-limit files are preserved and refused, with startup diagnostics stating the actual size, limit and recovery advice.

**Unknown, corrupt, incomplete, linked, mixed or interrupted old data**, or a `TEAM_STORAGE_FAILED`, cached-entry or missing `composition-shim/index.js` notice, is not a claimed archived upgrade. Stop DSH using that directory and preserve all files; install alpha.12 with a separate empty `DSH_HOME`. For Web instances launched from the DSH repository, use the original terminal, checkout and data directory to remove just Team and restart as usual, leaving ordinary workspaces available:

```sh
pnpm dsh plugin --profile web remove dsh-agent-team
```

Avoid clearing, renaming, downgrading or merging data. If the old file or directory is damaged, restore the original backup/version or verify the new version in a separate empty environment. Alpha.11 does not guess legacy session identities or block every ordinary session in place of recognition.
