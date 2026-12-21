# Start a restricted session

English | [中文](index.md)

Suppose you want the assistant to read a project’s `src` directory and keep the other files private. After you [install](../INSTALL.md) Session Guard, choose “受限会话” (Restricted session) when you start a new session. For collaboration, see [Create your first team](team.en.md).

## Prepare a workspace

Choose a new workspace and put a sample file under `src`. Use an external editor or an unrestricted session to create `.dsh-guard/policy.yaml` at the workspace root. The restricted session itself cannot read or write this configuration directory.

```yaml
version: 1
tools:
  read:
    read:
      allow: [src]
```

This policy lets the file reader read files in `src`. It grants no other operations, tools or Web access. Restricted sessions use static allow and deny rules. To extend access, edit the policy outside the restricted session and confirm the change.

## Confirm access

In Session permissions, choose Review permissions. Check the workspace, policy source, tools and paths, then confirm activation. Ask the assistant to read your sample file, then a different file at the workspace root. The first request should return the contents. The second should be denied.

If the policy is missing or invalid, the session stays paused. Follow the on-screen instructions to fix the file externally. New sessions can reuse a trusted policy in the same workspace. After editing it, select “更改权限” (Change permissions), review the preview and choose “重新加载更改” (Reload changes). Reload the other restricted sessions in this workspace before continuing. Cancellation, expiration or another edit before confirmation leaves the new permissions inactive.

## Exit and upgrade

**Old teams and sessions are not migrated.** Keep your original environment, stop the old instance and start the new version in a separate empty directory. To switch back, stop the new version and reopen the original environment with the old version. Keep the data directories separate.
