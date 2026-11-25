import { useState } from 'react'
import { Link } from 'react-router'
import { ALL } from '../../../shared/api'
import { PageHeader } from '../../../shared/ui'
import { content } from '../hooks'
import { useContentT } from '../i18n'
import type { ContentProject } from '../model/types'
import { contentPaths } from '../paths'
import { ExportCsvButton } from './common/ExportCsvButton'
import { QueryState } from './common/QueryState'
import { useConfirmDelete } from './common/useConfirmDelete'
import { ProjectDialog } from './forms/ProjectDialog'

/** All projects (niches): create, edit, delete and open one. */
export function ProjectsPage() {
  const t = useContentT()
  const projects = content.projects.useList(ALL)
  const { askDelete, confirmDialog } = useConfirmDelete(content.projects.useDelete())
  const [editing, setEditing] = useState<ContentProject | 'new' | null>(null)

  return (
    <>
      <PageHeader
        title={t('projects.title')}
        back={{ to: contentPaths.overview, label: t('overview.title') }}
        actions={
          <>
            <ExportCsvButton />
            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
              {t('projects.new')}
            </button>
          </>
        }
      />
      <QueryState query={projects} isEmpty={(d) => d.results.length === 0} empty={t('projects.empty')}>
        {(data) => (
          <div className="card overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('fields.name')}</th>
                  <th>{t('fields.description')}</th>
                  <th>
                    <span className="sr-only">{t('common.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((project) => (
                  <tr key={project.id}>
                    <td>
                      <Link className="btn-link" to={contentPaths.project(project.id)}>
                        {project.name}
                      </Link>
                    </td>
                    <td className="text-slate-600">{project.description}</td>
                    <td className="space-x-3 whitespace-nowrap text-right">
                      <button type="button" className="btn-link" onClick={() => setEditing(project)}>
                        {t('common.edit')}
                      </button>
                      <button
                        type="button"
                        className="btn-link text-red-700"
                        onClick={() =>
                          void askDelete(project.id, {
                            title: t('projects.deleteTitle'),
                            message: t('projects.deleteMessage', { name: project.name }),
                            success: t('toasts.projectDeleted'),
                          })
                        }
                      >
                        {t('common.delete')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </QueryState>
      {editing && <ProjectDialog project={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {confirmDialog}
    </>
  )
}
