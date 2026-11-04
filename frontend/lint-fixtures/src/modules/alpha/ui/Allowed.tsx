// Imports module UI code may use: other modules' public APIs, its own internals, shared/,
// and legacy code through the module's legacy.ts.
import { CatalogEditor } from '../../catalogs'
import { SettingsPage } from '../../settings/index'
import { prospectPages } from '../../prospects'
import { useThing } from '../hooks'
import { Rule } from '../model/rules'
import { Card } from '../../../shared/ui'
import { http as ok } from '../../../shared/api'
import type { Id } from '../../../shared/api/types'
import { contacts } from '../legacy'

export type Used = Id
export const used = [CatalogEditor, SettingsPage, prospectPages, useThing, Rule, Card, ok, contacts]
