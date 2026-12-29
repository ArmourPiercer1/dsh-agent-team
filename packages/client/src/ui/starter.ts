export const starter = `---
schemaVersion: 7
blueprintId: project-team
revision: "1"
displayName: 项目协作
description: 检查项目资料，分工整理结论。
leader:
  templateId: leader
  persona: Assign the investigation and sign off on the result.
members:
  - templateId: researcher
    displayName: Researcher
    persona: Search the project sources and report the affected files.
  - templateId: operator
    displayName: Operator
    persona: Review the findings and prepare a written summary.
requirements: []
teamEnvelope:
  allow: [assign-task, create-member, send-message, report-progress, request-control, resolve-control, archive-member, restore-member]
memberEnvelopes:
  - templateId: leader
    envelope:
      allow: [assign-task, create-member, send-message, resolve-control, archive-member, restore-member]
      deny: []
  - templateId: researcher
    envelope:
      allow: [send-message, report-progress, request-control]
      deny: []
  - templateId: operator
    envelope:
      allow: [send-message, report-progress, request-control]
      deny: []
policyStates:
  - id: default
    description: Local only.
quotas:
  team: { maxInstances: 4, maxConcurrent: 4 }
  members: { maxInstances: 4, maxConcurrent: 2 }
permissionMutationEnvelope:
  rules: []
teamHardEnvelope:
  rules: []
memberIoCeilings:
  - templateId: researcher
    io:
      read: { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      write: { mode: restricted, allow: [], ask: [], deny: [] }
      network: { mode: deny, default: deny }
  - templateId: operator
    io:
      read: { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      write: { mode: restricted, allow: [], ask: [], deny: [] }
      network: { mode: deny, default: deny }
toolBindings:
  - owner: dsh.fs
    name: read
    authorization: allow
    io:
      read: { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      write: { mode: restricted, allow: [], ask: [], deny: [] }
      network: { mode: deny, default: deny }
    execution:
      implementationOrigin: dsh-native
      executionBoundary: trusted-host
metadata: {}
---
`
