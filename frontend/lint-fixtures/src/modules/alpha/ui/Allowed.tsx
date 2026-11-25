// Imports module UI code may use: other modules' public APIs, its own internals and shared/
// (but not the HTTP client, which only a module's api.ts reaches).
import { CatalogEditor } from '../../catalogs'
import { SettingsPage } from '../../settings/index'
import { prospectPages } from '../../prospects'
import { useThing } from '../hooks'
import { Rule } from '../model/rules'
import { Card } from '../../../shared/ui'
import { ApiError } from '../../../shared/api'
import type { Id } from '../../../shared/api/types'

export type Used = Id
export const used = [CatalogEditor, SettingsPage, prospectPages, useThing, Rule, Card, ApiError]
