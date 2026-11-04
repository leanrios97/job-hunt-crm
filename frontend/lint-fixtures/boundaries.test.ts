// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Lints the fixtures under src/ here with the real .oxlintrc.json and checks that each
 * boundary rule fires where it should, and only there. The fixtures are excluded from the
 * normal `npm run lint` (.eslintignore); linting them by path bypasses that.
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

describe('import boundaries (oxlint)', () => {
  it('module UI: no deep imports, no app/, no HTTP client', () => {
    expect(reported('modules/alpha/ui/Violations.tsx')).toEqual(
      [
        `../../catalogs/hooks -> ${DEEP}`,
        `../../catalogs/model/types -> ${DEEP}`,
        `../../applications/hooks -> ${DEEP}`,
        `../../companies/ui/QuickAddCompany -> ${DEEP}`,
        `../../../app/router -> ${APP}`,
        `../../../shared/api/client -> ${HTTP}`,
      ].sort(),
    )
  })

  it('module UI: public APIs, own internals and shared/ are allowed', () => {
    expect(reported('modules/alpha/ui/Allowed.tsx')).toEqual([])
  })

  it('module non-UI code may use the HTTP client but not app/ or deep imports', () => {
    expect(reported('modules/alpha/hooks.ts')).toEqual([`../settings/keys -> ${DEEP}`, `../../app/router -> ${APP}`].sort())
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
