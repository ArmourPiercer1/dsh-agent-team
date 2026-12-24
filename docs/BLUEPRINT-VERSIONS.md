# Blueprint document versions

This page defines which blueprint document versions the parser accepts and which version authors should use. For language rules see [Blueprint grammar](design/21-blueprint-language.md). Link here from other guides.

## New documents

Each saved source declares exactly one integer `schemaVersion`. The version selects a closed set of fields, a parser and a content hash projection.

Use the following version when creating a team or authoring a new revision.

**Recommended version for new documents: `8`.** Versions 3 through 7 remain accepted. Versions 1 and 2 are retired.

### Choosing a sandbox

Only v6 accepts the optional top-level key `sandboxBackend`. This fragment selects bubblewrap for the team.

```yaml
schemaVersion: 6
sandboxBackend: bwrap
```

The only other valid value is `landlock`. Omission always selects Landlock, including in older documents. An unavailable or incompatible backend causes refusal. The runtime never switches backends automatically.

An explicit selection participates in the content hash. An omitted selection stays absent in the parsed document, so adding `sandboxBackend: landlock` changes content identity even though it selects the same backend.

The optional `reviewRouting` block works in v5 and v6. Omission keeps review routing off. A host row opting into Alpha.6 requires an enabled block.

## Version rules

Each version inherits the preceding version’s fields. A key introduced in a later version is unknown to all earlier versions. The parser leaves older content hashes unchanged.

To change the backend for an existing design, create a new revision. A team keeps its bound snapshot when a file is updated.

| Version | Fields and runtime consequences | Example |
| --- | --- | --- |
| **8** | Adds optional `skillLibraries` (unique library id, absolute or `~/` path, skill inventory with `SKILL.md` content hashes) and replaces template `capabilities.skills` with a closed policy: `default` (`disabled` or `runtime-adjustable`) and `entries` (`library`, `name`, `availability`, optional `mountOnStart`). v3–v7 documents keep parsing and hashing as before and create no runtime skill mounts. | A v7 document with `skillLibraries` added and template policies authored as structured `capabilities.skills`. |
| **7** | Adds optional per-template `toolRestrictions` under `memberIoCeilings`. | A v6 document with narrowed tool restrictions. |
| **6** | Adds optional `sandboxBackend`. Strong validation checks declared process policies against the selected backend. | [Trial revision 5](trial/trial-team.v6.yaml) |
| **5** | Adds optional `reviewRouting`. When enabled, ordinary approvals go to the named Officer subject to the declared Leader exceptions. | [Trial revision 4](trial/trial-team.v5.yaml) |
| **4** | Adds optional `toolBindings` and `memberIoCeilings`. A governed member needs a ceiling. A process call needs both execution authorization and an execution boundary. | Omit `reviewRouting` from the v5 example and give the document a new revision. |
| **3** | Requires `permissionMutationEnvelope` and `teamHardEnvelope`. Cannot declare governed member ceilings or review routing. | The inline bootstrap anchor in [cordis.patch.yml](../cordis.patch.yml) |
| **1, 2** | Retired versions remain discoverable by identity. Resolution requires migration. The retired set is the defined set minus the supported set. | Author a new revision. |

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
