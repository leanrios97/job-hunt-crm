// Public API of the catalogs module: the editable option catalogs (statuses, sources, stages).
// Only what other code uses: the editor for Settings and the status colors for badges.
export { CATALOG_KINDS, type CatalogKind, type StatusColor } from './model/types'
export { statusTone } from './model/statusTone'
export { CatalogEditor } from './ui/CatalogEditor'
