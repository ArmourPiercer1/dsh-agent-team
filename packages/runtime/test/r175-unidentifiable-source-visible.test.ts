/**
 * r175-unidentifiable-source-visible.test.ts — R175 (issue #841 residual): a
 * saved Blueprint file whose IDENTITY cannot be read at all is still kept out of
 * the catalog (plan §7.4: no identity → nothing to list), but the drop must no
 * longer be SILENT.
 *
 * THE GAP THIS FILE CLOSES. R173 taught the catalog to list a source whose
 * identity reads but whose document does not strongly parse (`migrationState:
 * 'unreadable'` + `broken`). A source whose identity cannot be read — invalid
 * YAML, missing frontmatter, bad id/revision — is a different arm: the
 * inspector returns `rejected` WITH closed diagnostics, and the catalog threw
 * those diagnostics away and `continue`d. The R173 tag fleet measured the
 * consequence on a real host (`.artifacts/r173/fleet/evidence/r173-w3/`): a file
 * containing `{{{` simply did not appear in `catalog.list`, and NOTHING anywhere
 * said the file had been skipped rather than accepted. The operator's only
 * observable was an absence.
 *
 * WHAT IS ASSERTED, AND WHY EACH LEG EXISTS:
 *   - the unidentifiable file is STILL not a catalog row (the §7.4 boundary is
 *     preserved: this test pins the LAW, it does not widen it);
 *   - the host log names the file and the inspector's own closed reason, so the
 *     absence has an explanation;
 *   - the warning is emitted ONCE per (file, reason) even though `listIdentities`
 *     rescans on every read — a read path must not be a log amplifier;
 *   - a healthy sibling is unaffected: no warning, still listed as `current`.
 *
 * Runner note: the plain-node vitest shim forbids async `it()` bodies, so the
 * world is built at module load and the bodies assert synchronously.
 *
 * @module @dsh-agent-team/runtime/test/r175-unidentifiable-source-visible
 */
import { afterAll, describe, expect, it } from 'vitest'
import { mkdirSync, rmSync, writeFileSync } from 'fs'
import { fileURLToPath } from 'url'

import { revisionSource } from '../../domain/blueprint/testdata/fixtures.js'

import { createBlueprintAuthority } from '../src/plugin/blueprint-authority.js'
import type {
  BlueprintRegistryPort,
  BlueprintRegistryRecordView,
} from '../src/plugin/blueprint-authority.js'
import { createBlueprintSourceIndex } from '../src/plugin/blueprint-source-index.js'

const thisFile = fileURLToPath(import.meta.url)
const sep = thisFile.includes('\\') ? '\\' : '/'
const scratchRoot = thisFile.slice(0, thisFile.lastIndexOf(sep)) + sep + '.tmp-r175-unidentifiable'

rmSync(scratchRoot, { recursive: true, force: true })

function makeDir(name: string): string {
  const p = scratchRoot + sep + name
  mkdirSync(p, { recursive: true })
  return p
}

afterAll(() => {
  rmSync(scratchRoot, { recursive: true, force: true })
})

class MemRegistry implements BlueprintRegistryPort {
  get(_blueprintId: string, _revision: string): BlueprintRegistryRecordView | undefined {
    return undefined
  }

  list(): readonly BlueprintRegistryRecordView[] {
    return []
  }

  async freeze(input: {
    readonly blueprintId: string
    readonly revision: string
    readonly contentHash: string
    readonly source: string
    readonly frozenAt: string
  }): Promise<BlueprintRegistryRecordView> {
    throw new Error(`r175 fixtures never freeze: ${input.blueprintId}@${input.revision}`)
  }
}

const ANCHOR = revisionSource('r175.anchor', '1', 'R175 anchor lead.')
const HEALTHY = revisionSource('r175.healthy', '1', 'R175 healthy lead.')
/** Identity-unreadable on purpose: the frontmatter decoder cannot parse this. */
const GARBAGE = '{{{\nthis is not a blueprint document\n'

const worldDir = makeDir('world')
writeFileSync(worldDir + sep + 'healthy.yaml', HEALTHY)
writeFileSync(worldDir + sep + 'garbage.yaml', GARBAGE)

const warnings: string[] = []
const originalWarn = console.warn
console.warn = (...args: unknown[]) => {
  warnings.push(args.map((a) => String(a)).join(' '))
}

const authority = createBlueprintAuthority({
  bootstrapSource: ANCHOR,
  sourceIndex: createBlueprintSourceIndex({ blueprintDir: worldDir }),
  registry: new MemRegistry(),
})

const firstRead = authority.listIdentities()
const secondRead = authority.listIdentities()

console.warn = originalWarn

afterAll(() => {
  console.warn = originalWarn
})

describe('r175 — an unidentifiable saved source is skipped loudly, not silently', () => {
  it('§7.4 boundary preserved: the file is still not a catalog row', () => {
    const ids = firstRead.map((identity) => identity.blueprintId)
    expect(ids).not.toContain('garbage')
    expect(ids).toContain('r175.healthy')
    expect(secondRead.map((identity) => identity.blueprintId)).toEqual(ids)
  })

  it('the host log names the skipped file and the inspector reason', () => {
    const aboutGarbage = warnings.filter((line) => line.includes('garbage.yaml'))
    expect(aboutGarbage).toHaveLength(1)
    expect(aboutGarbage[0]).toContain('NOT listed in the catalog')
    // The closed reason for a file with no readable identity, verbatim from the
    // domain inspector: the fixture has no `---` frontmatter block at all, so the
    // first failing check is `frontmatter-missing`, not `yaml-invalid`.
    expect(aboutGarbage[0]).toContain('frontmatter-missing')
  })

  it('a healthy sibling produces no warning and is listed as current', () => {
    expect(warnings.filter((line) => line.includes('healthy.yaml'))).toHaveLength(0)
    const healthy = firstRead.find((identity) => identity.blueprintId === 'r175.healthy')
    expect(healthy?.migrationState).toBe('current')
  })

  it('the warning is deduplicated across rescans (a read is not a log amplifier)', () => {
    expect(warnings.filter((line) => line.includes('garbage.yaml'))).toHaveLength(1)
  })
})
