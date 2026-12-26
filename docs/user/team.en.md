# Your First Team

English | [中文](team.md)

Complete the [installation](../INSTALL.md), then open the [user guide](index.en.md). This walkthrough launches your first team with one small task.

## Start With a Small Task

Try “Review the project documentation and list three things to confirm before installation. Do not edit files.” Click “新建团队” (New team). The page checks the blueprint. Use the example, or import a `.md`, `.yaml`, or `.yml` file with “导入蓝图” (Import blueprint). Choose a preset in step 1 and click “下一步” (Next). In step 2, enter a “团队名称” (Team name), such as “入门检查”, then click “创建团队” (Create team). Creating a team does not start a model request.

The new team opens in the Leader conversation. Before the first turn, DSH lists the current conversation as “新会话” (New conversation). If you switch away, open “历史团队” (Team history) and search by name. You only need to create the team once. The sidebar shows the team name after the first turn.

There are no working members yet. In Team, click “新成员” (New member), choose a role, review its model and permissions, then click “确认添加” (Confirm add). You can also ask the Leader in Chat to create or choose members and delegate the task. New members show “空闲” (Idle) until they receive work.

## Switch Between Chat, Trace, and Team

The Leader conversation has tabs for “对话” (Chat), “轨迹” (Trace), and “团队” (Team). Your Chat draft survives switching. On narrow screens, choose Team from “更多会话视图” (More conversation views).

Approval requests from another window leave your current view in place. If several windows share one DSH profile, reloading may open the member conversation most recently visited in another window. Choose “返回 Leader” to restore the Team tab and event filter you selected.

The Team view opens on a dashboard showing members, active work, pending and resolved decisions, and the work pulse. Use “团队事件” (Team events) for activity. Clicking a member opens details without waking it. Click “进入成员会话” (Enter member conversation) to visit, then “返回 Leader” (Return to Leader). The Team tab and reading position remain.

Member details show how long a member has waited for the model. Once the reply starts, you can see the time since the last update. If progress stalls, open the member conversation to check. Other processes can also change workspace files, so check the tool history to confirm who made a change.

## Review Approvals and Confirm Results

When a member needs extra permission, “待我审批” (Pending my approval) appears in Chat and Team. Click “查看申请” (View request) to check the command, working directory, extra read and write paths, and expiration time. Choose “拒绝” (Deny) or “允许一次” (Allow once). Denial means this request does not run. Allow once covers only that single independent terminal operation.

“已允许，尚未执行” (Allowed, not yet executed) means permission is granted, not that the command finished. In Team, open “已裁决” (Resolved) and follow “尚未启动” (Not started) and “执行中” (Running) until “执行成功” (Succeeded) or “执行失败” (Failed). Only Succeeded confirms a result. If you see “执行结果待确认” (Result needs confirmation), refresh before resending. Expired or revoked requests need a new submission.

## Fix Errors, Restore, and Leave

If blueprint validation fails, read the error on the creation page, correct the file, and import it again. Imported files must not exceed 900,000 bytes and must use UTF-8. If unsure, click “使用示例” (Use example) to restore the built-in blueprint. If offline, reconnect before creating a team or submitting an approval. If access is denied, reconnect from an authorized device and choose “重试” (Retry).

In Leader, open member details and click “归档成员” (Archive member), then “确认归档” (Confirm archive). This stops current work and keeps the conversation record. “恢复成员” (Restore member) does not rerun the previous task, so assign work again if needed. Use “返回 Leader” to leave a member conversation. After disconnecting, refreshing, or restarting, open the team from “历史团队” (Team history) to return to its Leader. Other members are not woken automatically.

## Use Team in a Headless Profile

In a no-Web headless profile with Team installed, an ordinary headless session receives the `team_owner` tool. It has the same permissions as a Web owner; Team members, Web profiles, and SDK profiles cannot see it. Existing Team member permissions, quotas, and approval rules still apply.

The tool selects an operation with `action` and passes its fields in `data`. A typical flow:

1. Use `workspace-add` (`path`) to register an existing working directory; use `workspaces` to list registered directories.
2. Use `preview` (`source`, `workspace`) to obtain the blueprint digest, then `create` (`workspace`, `name`, `source`, `digest`) to create the Team.
3. Use `hire` to add a member and `member-life` to archive or restore one; use `show`, `permissions`, `review`, `decide`, and related actions to inspect or manage the Team.
4. Use `deliver` (`workspace`, `team`, `prompt`; optional `member`, `wait`) to send a message to the Leader or a named member. By default it waits for the target session to become idle and returns the latest reply; set `wait` to `false` to submit only, then use `await` to wait for and retrieve the reply.

For example, ask an ordinary headless session: “Use `team_owner` to register this directory, create a Team, deliver the task below to its Leader, and wait for the reply: ….” The one-shot `dsh headless` runner still cannot adopt a session recorded with a Team preset; headless operation uses `team_owner` from an ordinary session and does not require `--session-id`. See the [installation guide](../INSTALL.md) for installation steps.

## Upgrading from an older Team

Stop the old DSH instance and plugin first. Recognized valid v0.3.6 Team data may remain in the same `DSH_HOME`: old data is preserved read-only, and old Leader or Member sessions keep readable host history but cannot start new model steps or execute tools. The Team tab on an old session explains that it was created by the older Team and offers a New Team action. History groups new teams and archived legacy teams. Old teams, members, tasks, grants and stored blueprint snapshots are not restored or inherited; standalone blueprint files valid for the current v3-v7 format can create new teams. Unknown, corrupt or unidentifiable old data stops Team and asks you to preserve the directory and use a separate empty environment. Never run the old and new plugins together; to switch back, stop the new version first and open the original environment with the old version.
