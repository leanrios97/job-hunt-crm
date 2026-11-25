// Public API of the CV module: CV variants (pages), the CV document and its client-side
// resolution (preview of unsaved variants and of the master CV).
import './keys' // registers what CV reads derive from

export { CvVariantEditorPage } from './ui/CvVariantEditorPage'
export { CvVariantsPage } from './ui/CvVariantsPage'
export { CvPrintPage } from './ui/CvPrintPage'
export { CvDocument } from './ui/CvDocument'
export { CvPreview } from './ui/CvPreview'
export { cvVariants, useRenderedCv } from './hooks'
export type { CvVariant, RenderedCv } from './model/types'
export { EMPTY_SELECTION, OTHER_CATEGORY, groupSkills, resolveCv, type CvSelection } from './model/resolveCv'
export { describeExperience, describeProject, describeSkill } from './model/describe'
export { cvKeys } from './keys'
