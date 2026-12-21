# Architecture guide

English | [中文](architecture.md)

Start with the [user guide](user/index.en.md), the [maintenance guide](developer/v040.md), or the [architecture and permissions decisions](design/31-v040-rebuild.md).

## Two products on public host APIs

You can install Team and Session Guard separately. Both ship the execution code they need. Each session has one execution owner. Restricted ordinary sessions use three shared layers and their own settings. Team also assembles the domain, storage, tools, remote interface and client in [team.ts](../packages/runtime/src/composition/team.ts). Both products use public host exports to detect capabilities, bind sessions and release resources. The [Session Guard entry point](../packages/session-guard/src/index.ts) uses the same [preset adapter](../packages/dsh-adapter/src/preset.ts).

## Three shared layers

- **Policy** normalizes and combines rules and explains decisions without depending on the host, a database or a clock.
- **Execution** checks files, processes, terminals and Web requests against immutable snapshots, caller identity, generation and revision. It handles cancellation, cleanup and receipts.
- **Host adaptation** checks the public API and passes session, tool and service ownership to execution.

Dependencies point toward policy. See the [layer declarations](../scripts/v040/targets.mjs).

## Team application and composition

The domain depends only on policy. Use cases organize members, approvals, work and recovery. They accept execution results without constructing adapters. Storage depends only on the domain. The composition layer checks it against the ports the application defines. Tools and remote requests use the same use cases. The client sees only authorized projections. Use cases exclude imports from composition, and storage excludes runtime imports to keep dependencies acyclic.

DSH owns the Conversation, Trace and Team tabs in the Leader session. The [Team view](../packages/client/src/ui/TeamView.tsx) restores its section, filters and reading position within that session. Approvals and refreshes update content in place. Leaving the view cancels pending navigation.

## Persistent revocation and one-time approval

Revocation blocks new calls, records the intent and conditionally commits the revision. The old generation stops and outstanding work settles before the new rules take effect. A one-time approval releases only the matching request and preserves persistent denials. Requests are stored before approval. Execution rechecks identity, revision, tool, target and expiry and consumes the approval once against the live identity and request digest. An unknown result may have run, so it must never trigger automatic replay.

## Extending and testing

For a tool on an existing execution path, declare its trusted source, owner, effects, execution boundary and service ownership. Supply input extraction and contract cases. Reject the tool if its executor cannot enforce those rules. Select checks by product, host, tool, backend and operation. Verify each product alone, both installation orders and teardown with both installed.
