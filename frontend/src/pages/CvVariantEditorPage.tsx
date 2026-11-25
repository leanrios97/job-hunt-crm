import { CvVariantEditorPage as Editor } from '../modules/cv'
import { useProfile } from '../modules/profile'

/** Route page: the CV module's editor fed with the master profile (cv and profile stay independent of each other). */
export function CvVariantEditorPage() {
  return <Editor profile={useProfile()} />
}
