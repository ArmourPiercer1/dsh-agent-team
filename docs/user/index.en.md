# Team mode user documentation

English | [中文](index.md)

Team mode is DSH's team working mode: a Leader agent assembles a team from a saved blueprint, delegates tasks to member agents, and passes every tool call through admission and approval. This layer is written for the people who use it — installing, building a team, granting, troubleshooting; it is not for the people who change the code (those are the readers of [architecture.md](../architecture.en.md)).

## 1. Start here

1. Install and cold start: [INSTALL.md](../INSTALL.md), [INSTALL-COLD-START.md](../INSTALL-COLD-START.md).
2. Walk through the trial flow: [TRIAL-GUIDE.md](../TRIAL-GUIDE.md).
3. Write your first blueprint: [blueprint-authoring.md](../blueprint-authoring.md).

## 2. Concepts

| Concept | In one line | Details |
| --- | --- | --- |
| Team mode | Working in teams on top of DSH | this page |
| blueprint | The saved team source (YAML), compiled when a team is created | [blueprint-authoring.md](../blueprint-authoring.md) |
| Leader / Member | The two roles of assembly and delegation; a member is a MemberInstance | [TEAM-PRESETS.md](../TEAM-PRESETS.md) |
| preset | A reusable template of roles and tool configuration | [TEAM-PRESETS.md](../TEAM-PRESETS.md) |
| permission | Computed per call over a scope; an allow covers that scope once | [TRIAL-GUIDE.md](../TRIAL-GUIDE.md) |
| approval | A runtime governance decision, distinct from code review | [TRIAL-GUIDE.md](../TRIAL-GUIDE.md) |

## 3. Guides

- Building teams and presets: [TEAM-PRESETS.md](../TEAM-PRESETS.md).
- Semantics of preview and stop: [PREVIEW-STOP-SEMANTICS.md](../PREVIEW-STOP-SEMANTICS.md).
- Recovery and troubleshooting: [RECOVERY.md](../RECOVERY.md).
- Operating a live instance: [DEV-LIVE-OPERATOR-GUIDE.md](../DEV-LIVE-OPERATOR-GUIDE.md).

## 4. Current status

The trial version, the current phase, and known blockers are not maintained here: take the newest dated snapshot in [STATUS.md](../STATUS.md) and the newest entry of `dev/agent-workflow/SESSION_ROUTER_LOG.md`. The release process and its rulings are in [RELEASE.md](../RELEASE.md).

## 5. What this layer becomes

This directory is the "product documentation" layer of the documentation tiers: only what users need, maintained bilingually, one topic per page. Sections 1–3 above currently point at existing files in the root of `docs/`; they are the migration source, and the migration follows the ledger in [AGENTS.md](../AGENTS.md) §10 page by page — the body text is never rewritten, only paths and references.
