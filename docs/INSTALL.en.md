# Install Team and Session Guard

English | [中文](INSTALL.md)

Check [project status](STATUS.md) for released versions and versions under review. This guide covers v0.4.0 and supports installation from a published tag or a local build in an isolated profile.

## Choose a product

- Choose `dsh-agent-team` for a Leader who delegates tasks, a Team dashboard and shared approvals. See [Create your first team](user/team.en.md).
- Choose `dsh-session-guard` for a workspace policy that restricts an ordinary session. See [Start a restricted session](user/index.en.md).
- Install both in either order if you need both. Pick one preset per new session. Existing ordinary sessions retain their permissions.

## Prepare the environment

Use Linux x64 and DSH 0.3.0-rc.1. Other versions have different [host capabilities](developer/host-support.md). Check your backend before you start. Landlock is the default. If you select bwrap, install bubblewrap and allow the required namespaces. A restricted operation stops if the backend cannot enforce the policy. The product never switches backends automatically.

**Old teams, sessions and grants are not migrated.** Stop the previous instance and its tasks and keep its data. Use a separate empty `DSH_HOME` and an empty workspace for the new version. Keep production credentials out of the test profile.

## Install from a trial tag

Use these steps once `v0.4.0-alpha.6` appears in the [remote tags](https://github.com/ArmourPiercer1/dsh-agent-team/tags). Set `DSH_CLI` to the JavaScript entry point of your installed rc.1 CLI. Use a separate empty directory for `DSH_HOME`. You can install either product without development dependencies or a local build.

For a smaller download, get the product's `.tgz` and `SHA256SUMS` from the [prerelease](https://github.com/ArmourPiercer1/dsh-agent-team/releases/tag/v0.4.0-alpha.6). Run `sha256sum --check --ignore-missing SHA256SUMS` in the download directory. Check that your chosen file reports OK. Keep the archive and enter its absolute path on the trial instance's plugin page. Alternatively, in a fresh terminal set `ARCHIVE` to that path and use the commands below. Save the printed directory and use it for subsequent Web starts.

```sh
trial_home=$(mktemp -d) && export DSH_HOME="$trial_home"
printf '%s\n' "${trial_home:?}"
DSH_HOME="${trial_home:?}" node "${DSH_CLI:?}" plugin --profile web add --offline --ignore-scripts "${ARCHIVE:?}"
```

For Team, add `github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.6` on the DSH plugin page or run the following command.

```sh
DSH_HOME="${DSH_HOME:?}" node "${DSH_CLI:?}" plugin --profile web add --ignore-scripts \
  'github:ArmourPiercer1/dsh-agent-team#v0.4.0-alpha.6'
```

For an ordinary restricted session, install Session Guard separately. The repository root installs Team. These commands extract the Guard manifest and compiled files from the same tag. Run them in a temporary directory.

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

Keep the local archive. Start the web profile with the same `DSH_HOME`. Try [a small team task](user/team.en.md) to verify delegation and approvals, or check file access in a [restricted session](user/index.en.md).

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

## Resolve a directory mismatch or switch back

If the plugin page reports a missing `composition-shim/index.js` or a restart fails with `TEAM_STORAGE_FAILED` after replacing an old version, stop DSH first. For Web instances launched from the DSH repository, use the original terminal, checkout and data directory to remove just Team. Keep `storages/team_domain.json` intact and restart DSH as usual.

```sh
pnpm dsh plugin --profile web remove dsh-agent-team
```

Alpha.6 keeps the previous-entry compatibility and forwards the previous entry when DSH has cached it. In a legacy-only Team home, ordinary workspaces remain available. New Team explains how to switch directories. No old task resumes. If DSH reports older, unknown, mixed or partially initialized data, keep the directory intact. Install in a new empty directory. Avoid clearing, renaming, downgrading or merging data. Before switching back, stop the new instance and verify its tasks have stopped. Open the original environment only with the original version. Each version keeps its own changes.
