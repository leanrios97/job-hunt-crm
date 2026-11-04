// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Lints the fixtures under src/ here with the real .oxlintrc.json and checks that each
 * boundary rule fires where it should, and only there. `npm run lint` skips this folder
 * (oxlint reads .eslintignore by default); naming the folder on the command line, as
 * below, lints it anyway.
 */
const root = resolve(__dirname, '..')

type Diagnostic = { filename: string; help?: string; message: string; code: string }

function lintFixtures(): Diagnostic[] {
  const run = (): string => {
    try {
      return execFileSync(process.execPath, [resolve(root, 'node_modules/oxlint/bin/oxlint'), '-f', 'json', 'lint-fixtures/src'], {
        cwd: root,
        encoding: 'utf8',
      })
    } catch (error) {
      // oxlint exits 1 when it reports errors, which is the point here.
      return (error as { stdout: string }).stdout
    }
  }
  return (JSON.parse(run()) as { diagnostics: Diagnostic[] }).diagnostics.map((d) => ({ ...d, filename: d.filename.split('\\').join('/') }))
}

const diagnostics = lintFixtures()
const reported = (file: string) =>
  diagnostics
    .filter((d) => d.filename === `lint-fixtures/src/${file}`)
    .map((d) => `${d.message.match(/'([^']+)'/)?.[1]} -> ${d.help}`)
    .sort()

const APP = 'Modules must not import app/: the app composes modules, not the other way round.'
const DEEP = 'Import another module only through its public API (modules/<name>, i.e. its index).'
const HTTP = "UI must not call the HTTP client directly; go through the module's hooks."
const SHARED = 'shared/ is domain-free: it must not import app/, modules or legacy domain folders.'
const LEGACY = 'Import a module only through its public API (modules/<name> or modules/<name>/index).'
const VIA_LEGACY_TS = 'Modules reach legacy code (api/, features/, pages/, components/) only through their legacy.ts.'

describe('import boundaries (oxlint)', () => {
  it('module UI: no deep imports, no app/, no HTTP client, no legacy code', () => {
    expect(reported('modules/alpha/ui/Violations.tsx')).toEqual(
      [
        `../../catalogs/hooks -> ${DEEP}`,
        `../../catalogs/model/types -> ${DEEP}`,
        `../../applications/hooks -> ${DEEP}`,
        `../../companies/ui/QuickAddCompany -> ${DEEP}`,
        `../../prospects/hooks -> ${DEEP}`,
        `../../../app/router -> ${APP}`,
        `../../../shared/api/client -> ${HTTP}`,
        `../../../api/hooks -> ${VIA_LEGACY_TS}`,
        `../../../features/contacts/ContactsPicker -> ${VIA_LEGACY_TS}`,
        `../../../components/Modal -> ${VIA_LEGACY_TS}`,
        `../../../pages/DashboardPage -> ${VIA_LEGACY_TS}`,
      ].sort(),
    )
  })

  it('module UI: public APIs, own internals, shared/ and the own legacy.ts are allowed', () => {
    expect(reported('modules/alpha/ui/Allowed.tsx')).toEqual([])
  })

  it('module non-UI code may use the HTTP client but not app/, deep imports or legacy code', () => {
    expect(reported('modules/alpha/hooks.ts')).toEqual(
      [`../settings/keys -> ${DEEP}`, `../../app/router -> ${APP}`, `../../api/types -> ${VIA_LEGACY_TS}`].sort(),
    )
  })

  it("a module's legacy.ts may import legacy code, and nothing else the rules ban", () => {
    expect(reported('modules/alpha/legacy.ts')).toEqual([`../catalogs/hooks -> ${DEEP}`, `../../app/router -> ${APP}`].sort())
  })

  it('shared/ stays domain-free', () => {
    expect(reported('shared/lib/Violations.ts')).toEqual(
      ['../../modules/catalogs', '../../app/router', '../../pages/DashboardPage', '../../api/hooks', '../../i18n'].map((p) => `${p} -> ${SHARED}`).sort(),
    )
  })

  it('shared/ui is domain-free and does not call the HTTP client', () => {
    expect(reported('shared/ui/Violations.tsx')).toEqual([`../api/client -> UI must not call the HTTP client directly; go through a module's hooks.`, `../../modules/catalogs -> ${SHARED}`].sort())
  })

  it('legacy code reaches modules only through their index', () => {
    expect(reported('pages/Violations.tsx')).toEqual([`../modules/catalogs/hooks -> ${LEGACY}`, `../modules/catalogs/model/types -> ${LEGACY}`].sort())
  })
})

/**
 * The deep-import rule lists every module by name, in several overrides (oxlint cannot
 * derive the list). Generating the config would add a build step in front of a plain
 * `oxlint` run, so this test keeps the hand-written lists honest instead: a new folder
 * under src/modules that is not in every list fails here, before a deep import into it
 * slips through.
 */
describe('module lists in .oxlintrc.json', () => {
  // The config is JSONC with whole-line comments only.
  const config = JSON.parse(
    readFileSync(resolve(root, '.oxlintrc.json'), 'utf8')
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n'),
  ) as { overrides: { rules: Record<string, [string, { patterns: { group: string[] }[] }]> }[] }

  const moduleLists = config.overrides
    .flatMap((o) => o.rules['no-restricted-imports']?.[1].patterns ?? [])
    .filter((p) => p.group.includes('!**/*/index'))
    .map((p) => p.group.flatMap((g) => g.match(/^\*\*\/([\w-]+)\/\*\*$/)?.[1] ?? []).sort())

  const modules = readdirSync(resolve(root, 'src/modules'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

  it('name every folder under src/modules, in every copy', () => {
    expect(moduleLists.length).toBeGreaterThanOrEqual(3)
    for (const list of moduleLists) expect(list).toEqual(modules)
  })
})
