# Blueprint document versions

This page defines which blueprint document versions the parser accepts and which version authors should use. For language rules see [Blueprint grammar](design/21-blueprint-language.md). Link here from other guides.

## New documents

Each saved source declares exactly one integer `schemaVersion`. The version selects a closed set of fields, a parser and a content hash projection.

Use the following version when creating a team or authoring a new revision.

**Recommended version for new documents: `9`.** Versions 3 through 8 remain accepted. Versions 1 and 2 are retired.

### Choosing a sandbox

v6 and later versions accept the optional top-level key `sandboxBackend`. This fragment selects bubblewrap for the team.

```yaml
schemaVersion: 6
sandboxBackend: bwrap
```

The only other valid value is `landlock`. Omission always selects Landlock, including in older documents. An unavailable or incompatible backend causes refusal. The runtime never switches backends automatically.

An explicit selection participates in the content hash. An omitted selection stays absent in the parsed document, so adding `sandboxBackend: landlock` changes content identity even though it selects the same backend.

The optional `reviewRouting` block works in v5 and later versions. Omission keeps review routing off. A host row opting into Alpha.6 requires an enabled block.

## Version rules

Each version inherits the preceding version’s fields. A key introduced in a later version is unknown to all earlier versions. The parser leaves older content hashes unchanged.

To change the backend for an existing design, create a new revision. A team keeps its bound snapshot when a file is updated.

| Version | Fields and runtime consequences | Example |
| --- | --- | --- |
| **9** | Adds optional top-level `externalTools` declarations. Each entry has `name`, `source`, `effect` (read, write, network or no-persistent-effect), `constraintMethod` (fs, subprocess, pty or none), `authorization` (allow, ask or deny) and, for controlled modes, `io`. `none` must not declare `io`; `no-persistent-effect` requires `none`; `pty` accepts only `write`. A controlled `source` is the installed plugin module loaded into the member's isolated Team scope; its declared tools are the only ones exposed from that module. A `none` tool uses the original host path without fine-grained control. Team creation pins each available external tool's definition fingerprint; changed definitions require a new blueprint and team, newly installed tools are not added to an existing team, and an uninstalled tool is hidden while the team stays usable. Current releases support controlled `fs` (file and Web services) and `none`; other constraint methods are refused during review. | A v8 document with `externalTools` added. |
| **8** | Adds optional `skillLibraries` (unique library id, absolute or `~/` path, skill inventory with `SKILL.md` content hashes) and replaces template `capabilities.skills` with a closed policy: `default` (`disabled` or `runtime-adjustable`) and `entries` (`library`, `name`, `availability`, optional `mountOnStart`). v3–v7 documents keep parsing and hashing as before and create no runtime skill mounts. | A v7 document with `skillLibraries` added and template policies authored as structured `capabilities.skills`. |
| **7** | Adds optional per-template `toolRestrictions` under `memberIoCeilings`. | A v6 document with narrowed tool restrictions. |
| **6** | Adds optional `sandboxBackend`. Strong validation checks declared process policies against the selected backend. | [Trial revision 5](trial/trial-team.v6.yaml) |
| **5** | Adds optional `reviewRouting`. When enabled, ordinary approvals go to the named Officer subject to the declared Leader exceptions. | [Trial revision 4](trial/trial-team.v5.yaml) |
| **4** | Adds optional `toolBindings` and `memberIoCeilings`. A governed member needs a ceiling. A process call needs both execution authorization and an execution boundary. | Omit `reviewRouting` from the v5 example and give the document a new revision. |
| **3** | Requires `permissionMutationEnvelope` and `teamHardEnvelope`. Cannot declare governed member ceilings or review routing. | The inline bootstrap anchor in [cordis.patch.yml](../cordis.patch.yml) |
| **1, 2** | Retired versions remain discoverable by identity. Resolution requires migration. The retired set is the defined set minus the supported set. | Author a new revision. |

## External plugin tools (v9)

A team can use tools from installed DSH plugins only through the blueprint's `externalTools` registry. The team's available tools are the intersection of that registry and the tools actually available at creation. The declaration's `effect` describes whether the tool has read, write, network or no persistent I/O effect; `constraintMethod` describes whether Team controls that effect through its existing native chains or leaves it unmanaged (`none`).

For a controlled tool, `source` must identify the installed plugin module that registers the tool. Team loads that module into the member's own scope and only exposes tools declared in the blueprint; undeclared tools from the same module stay unavailable. The module is trusted as configured by the blueprint author: Team does not verify that the tool's implementation actually uses the declared chain, and provides no guarantee about effects outside that chain. For `none`, Team does not load the module or constrain its I/O; the tool runs through its original host path.

A newly installed plugin does not add tools to an existing team. Changing a registered tool's definition produces `EXTERNAL_TOOL_CHANGED` and requires a new blueprint and team. Removing the plugin leaves the team running but hides the tool. Duplicate, reserved or unsupported declarations are refused during blueprint review. `deny`, `ask` and `allow` control whether a tool call is admitted and are independent from I/O/Web ranges; a denied tool does not enter I/O range calculation.

## Static validation

The strong parser checks each reachable confined process binding against the corresponding member ceiling. It checks pending file scopes both before approval and with an individual scope granted. Mediated filesystem operations keep their per-operation checks.

- Landlock cannot exclude a subtree from a recursive grant. Narrow the parent grant or select bwrap explicitly.
- With bwrap, exclude the same subtree from both axes to hide its contents. Excluding only writes preserves readable data as read-only.
- Place a write-only drop directory outside all readable roots. With bwrap, this layout also needs Landlock.
- Bound both effective path axes. Neither backend accepts destination-level network filters.

Validation checks declarations only. Startup still verifies the host and actual paths. Successful parsing does not prove that an OS sandbox is available.

Run the same strong parser used for blueprint resolution.

```sh
node scripts/blueprint-validate.mjs docs/trial/trial-team.v6.yaml
```

## Refusals

- `ADMISSION_ALPHA6_ROUTING_REQUIRED` indicates missing enabled review routing on an opted-in row.
- `MALFORMED_DTO` identifies invalid authoring, including a bad backend value or an incompatible v6 policy. The latter includes the member, binding and rule path.
- `BLUEPRINT_MIGRATION_REQUIRED` identifies a retired document.
- `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` identifies an unknown version at the authority boundary.

See [Blueprint authoring](blueprint-authoring.md) for draft handling and [the trial guide](TRIAL-GUIDE.md) for the trial installation procedure.
