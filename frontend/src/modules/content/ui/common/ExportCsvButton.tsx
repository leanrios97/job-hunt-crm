import type { Id } from '../../../../shared/api'
import { exportCsvUrl } from '../../api'
import { useContentT } from '../../i18n'

/** Downloads the CSV of published content: of one project, or of all of them. */
export function ExportCsvButton({ projectId }: { projectId?: Id }) {
  const t = useContentT()
  return (
    <a className="btn" href={exportCsvUrl(projectId)} download>
      {t('common.exportCsv')}
    </a>
  )
}
