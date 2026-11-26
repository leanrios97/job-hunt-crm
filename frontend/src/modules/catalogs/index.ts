// Public API of the catalogs module: the editable option catalogs (statuses, sources, stages)
// and their read-only view, the choices every form, filter and badge uses.
// Side effect: registers what the choices derive from (see keys.ts).
import './keys'

export { CATALOG_KINDS, type CatalogKind, type StatusColor } from './model/types'
export { statusTone } from './model/statusTone'
export {
  choiceLabel,
  selectableOptions,
  type CatalogChoice,
  type Choice,
  type ChoiceGroup,
  type Choices,
  type StatusChoice,
} from './model/choices'
export { useLocalizedChoices } from './hooks'
export { CatalogEditor } from './ui/CatalogEditor'
export {
  ALL_STAGES,
  FUNNEL_STAGES,
  OFF_FLOW_STAGES,
  stageCounts,
  stageOf,
  type Stage,
  type StageCount,
} from './model/stage'
export { StageGlyph } from './ui/StageGlyph'
