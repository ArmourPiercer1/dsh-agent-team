# Architecture — ordered map

English | [中文](architecture.md)

This document is the **ordered map** of the repository's composition, one run's lifecycle, the host seams, and the extension points; read it before changing `packages/`. Type definitions and semantics are not here: the reference page for each topic is in `docs/design/20–30`, the per-topic decision ledger is [04-decision-register.md](design/04-decision-register.md), and the per-package contract is each package README.

## 1. Composition

The repository is the authoritative repository for DSH Team mode: Team mode is assembled into the DSH host as a set of packages; it never modifies the host.

| Package | Responsibility | Not responsible for |
| --- | --- | --- |
| `packages/contracts` | Frozen DTOs and shared identifiers; the contracts v1 field set | Behavior and IO |
| `packages/domain` | Pure domain model: blueprint, membership, lifecycle, policy, permission computation, tool governance, authority envelope | Persistence, processes, host calls |
| `packages/storage` | Schema, repositories, bindings, provisioning, and persistence operations | Domain judgment |
| `packages/runtime` | Assembly and execution face: activation, admission, approval, control, coordination, controlled FS, action routing, artifact reads | Definition of domain rules (consumes `domain`) |
| `packages/tools` | Tool-side adaptation: the harness tool surface and tool implementation wiring | Permission decisions |
| `packages/remote` | Remote face: transport and server wiring | UI presentation |
| `packages/client` | Client face and Web/UI assembly (including the composition shim) | Domain and storage |
| `packages/legacy` | Read-only legacy adaptation: session reading and teammate adapters | New features |
| `packages/testkit` | Test infrastructure: census, domain fixtures, fault injection | Product behavior |

Packages reference each other only through the public entry points of `package.json#exports`; a private cross-package subpath is a seam violation.

## 2. One run's lifecycle

```text
blueprint(YAML) → TeamSession + TeamDomain → MemberInstance
   → delegation → tool call
   → admission → approval case → consumption → provider settlement → result
   → durable fact (session/ledger) → client projection
```

The blueprint is saved source that is compiled into a TeamSession and TeamDomain when a team is created; a member is a MemberInstance, and delegation and tool calls both happen inside that instance's scope. One tool call's governance chain is four distinct durable facts: admission, the approval case, approval consumption, and provider settlement; none of them may be taken as evidence of another, nor as evidence that "the tool ran".

The rules, failure semantics, and timing of this chain live in [26-lifecycle-and-control.md](design/26-lifecycle-and-control.md), [25-single-call-permission.md](design/25-single-call-permission.md), and [27-execution-plane.md](design/27-execution-plane.md).

## 3. Host seams

This repository never writes the host tree, uses only the host's public surface, and replaces mode-B forks wholesale with a register entry. The standing text of rules R1–R3 is in the root [AGENTS.md](../AGENTS.md); the machine judgment is `scripts/verify-zero-core.mjs`.

| Rule | Judgment surface | Document |
| --- | --- | --- |
| R1 the host tree is never written | C1a / C1b / C2 / C3 / C5 | [30-host-seams.md](design/30-host-seams.md) |
| R2 public surface only | one C4 assertion per shipped package | [30-host-seams.md](design/30-host-seams.md) |
| R3 a mode-B fork is replaced wholesale and registered | `dev/engineering/forked-upstream-plugins.yaml` | [10-constraints.md](design/10-constraints.md) |

`cordis.patch.yml` is the shipped bundle's patch surface; it changes only this repository's own composition and never submits a patch upstream. The host version baseline is pinned in `tests/paths.mjs`, explained in [TEST_METHODS.md](TEST_METHODS.md).

## 4. Extension points

- **Tools**: a new tool goes through the `packages/tools` adaptation layer and declares its reachable range in permission resources; no new "allow by default".
- **Policy**: `packages/domain/policy` and the permission computation are pure functions; changing them changes rulings, so `docs/design/23–25` must change in the same commit.
- **UI**: `packages/client` only consumes projections and never decides domain facts in reverse; the rendering contract is in [29-remote-and-ui.md](design/29-remote-and-ui.md).
- **Remote**: a change to the `packages/remote` transport face must update contracts and evidence in the same change.
- **Preset / blueprint grammar**: the user-visible authoring surface is fixed by [21-blueprint-language.md](design/21-blueprint-language.md); a new field changes the design set first.

## 5. What to read next

| What you are about to do | Read first |
| --- | --- |
| Change domain or runtime code in `packages/` | [design/README.md](design/README.md) and the citation rules in [design/CANON.md](design/CANON.md) |
| Decide whether a product behavior is the current ruling | the matching T row in [04-decision-register.md](design/04-decision-register.md) |
| Learn which designs were rejected, and why | [03-rejected-designs.md](design/03-rejected-designs.md) |
| Ship and deliver | [12-delivery-and-release.md](design/12-delivery-and-release.md), [RELEASE.md](RELEASE.md) |
| Run tests and build an environment | [TEST_METHODS.md](TEST_METHODS.md), [INSTALL.md](INSTALL.md) |
| Land the current work | the current plan under `docs/plans/active/` |

## 6. Status and authority

The current phase, baseline SHA, and shipment status are not written here: the six-field current authority is the immutable snapshot that the `dev/engineering/current-authority.json` pointer resolves to (read entry `scripts/current-authority.mjs`), the per-round facts are in `dev/agent-workflow/SESSION_ROUTER_LOG.md`, and the snapshot is [STATUS.md](STATUS.md). This document describes structure, never progress.
