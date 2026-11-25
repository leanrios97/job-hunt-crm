import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { PageHeader, Tabs } from '../../../shared/ui'
import { content } from '../hooks'
import { useContentT } from '../i18n'
import { contentPaths } from '../paths'
import { ExportCsvButton } from './common/ExportCsvButton'
import { QueryState } from './common/QueryState'
import { useConfirmDelete } from './common/useConfirmDelete'
import { ProjectDialog } from './forms/ProjectDialog'
import { AccountsTab } from './tabs/AccountsTab'
import { IdeasTab } from './tabs/IdeasTab'
import { PiecesTab } from './tabs/PiecesTab'
import { PublishedTab } from './tabs/PublishedTab'
import { TopicsTab } from './tabs/TopicsTab'

/** One project with its working areas as tabs (the active tab lives in `?tab=`). */
export function ProjectDetailPage() {
  const t = useContentT()
  const navigate = useNavigate()
  const projectId = Number(useParams().projectId)
  const project = content.projects.useDetail(Number.isInteger(projectId) ? projectId : undefined)
  const { askDelete, confirmDialog } = useConfirmDelete(content.projects.useDelete())
  const [editing, setEditing] = useState(false)

  return (
    <QueryState query={project}>
      {(data) => (
        <>
          <PageHeader
            title={data.name}
            back={{ to: contentPaths.projects, label: t('projects.title') }}
            actions={
              <>
                <ExportCsvButton projectId={data.id} />
                <button type="button" className="btn" onClick={() => setEditing(true)}>
                  {t('common.edit')}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() =>
                    void askDelete(data.id, {
                      title: t('projects.deleteTitle'),
                      message: t('projects.deleteMessage', { name: data.name }),
                      success: t('toasts.projectDeleted'),
                    }).then((deleted) => deleted && navigate(contentPaths.projects, { replace: true }))
                  }
                >
                  {t('common.delete')}
                </button>
              </>
            }
          />
          {data.description && <p className="mb-4 text-sm text-slate-600">{data.description}</p>}
          {/* The shared tab list scrolls horizontally, which also makes it scroll vertically by 1px (the active tab's -mb-px border): that paints stray arrows on Windows. */}
          <div className="[&_[role=tablist]]:overflow-y-hidden">
          <Tabs
            label={t('project.tabs')}
            tabs={[
              { id: 'published', label: t('project.published'), content: <PublishedTab projectId={data.id} /> },
              { id: 'pieces', label: t('project.pieces'), content: <PiecesTab projectId={data.id} /> },
              { id: 'ideas', label: t('project.ideas'), content: <IdeasTab projectId={data.id} /> },
              { id: 'topics', label: t('project.topics'), content: <TopicsTab projectId={data.id} /> },
              { id: 'accounts', label: t('project.accounts'), content: <AccountsTab projectId={data.id} /> },
            ]}
          />
          </div>
          {editing && <ProjectDialog project={data} onClose={() => setEditing(false)} />}
          {confirmDialog}
        </>
      )}
    </QueryState>
  )
}
