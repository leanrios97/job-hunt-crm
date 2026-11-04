// Imports module UI code may use: other modules' public APIs, its own internals, shared/.
import { CatalogEditor } from '../../catalogs'
import { SettingsPage } from '../../settings/index'
import { useThing } from '../hooks'
import { Rule } from '../model/rules'
import { Card } from '../../../shared/ui'
import { http as ok } from '../../../shared/api'

export const used = [CatalogEditor, SettingsPage, useThing, Rule, Card, ok]
