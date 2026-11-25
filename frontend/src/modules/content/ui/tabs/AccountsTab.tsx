import { useState } from 'react'
import { ALL, type Id } from '../../../../shared/api'
import { safeHref } from '../../../../shared/lib'
import { content } from '../../hooks'
import { useContentT } from '../../i18n'
import type { Account } from '../../model/types'
import { AccountDialog } from '../forms/AccountDialog'
import { QueryState } from '../common/QueryState'
import { useConfirmDelete } from '../common/useConfirmDelete'

/** Accounts of a project: where its content is published. */
export function AccountsTab({ projectId }: { projectId: Id }) {
  const t = useContentT()
  const accounts = content.accounts.useList({ ...ALL, project: projectId })
  const { askDelete, confirmDialog } = useConfirmDelete(content.accounts.useDelete())
  const [editing, setEditing] = useState<Account | 'new' | null>(null)

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
          {t('accounts.new')}
        </button>
      </div>
      <QueryState query={accounts} isEmpty={(d) => d.results.length === 0} empty={t('accounts.empty')}>
        {(data) => (
          <div className="card overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('fields.platform')}</th>
                  <th>{t('fields.handle')}</th>
                  <th>{t('fields.url')}</th>
                  <th>
                    <span className="sr-only">{t('common.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((account) => (
                  <tr key={account.id}>
                    <td>{t(`platforms.${account.platform}`)}</td>
                    <td>{account.handle}</td>
                    <td>
                      {safeHref(account.url) ? (
                        <a className="btn-link" href={safeHref(account.url)} target="_blank" rel="noopener noreferrer">
                          {account.url}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="space-x-3 whitespace-nowrap text-right">
                      <button type="button" className="btn-link" onClick={() => setEditing(account)}>
                        {t('common.edit')}
                      </button>
                      <button
                        type="button"
                        className="btn-link text-red-700"
                        onClick={() =>
                          void askDelete(account.id, {
                            title: t('accounts.deleteTitle'),
                            message: t('accounts.deleteMessage', { handle: account.handle }),
                            success: t('toasts.accountDeleted'),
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
      {editing && <AccountDialog projectId={projectId} account={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {confirmDialog}
    </div>
  )
}
