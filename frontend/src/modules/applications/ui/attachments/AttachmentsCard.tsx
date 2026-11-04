import type { ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { Id } from '../../../../shared/api'
import { formatFileSize } from '../../../../shared/lib'
import { Card, Empty, useConfirm } from '../../../../shared/ui'
import { useAttachments, useDeleteAttachment, useUploadAttachments } from '../../hooks'
import type { Attachment } from '../../model/types'

/** The files of an application: upload, download and delete. */
export function AttachmentsCard({ applicationId }: { applicationId: Id }) {
  const { t } = useTranslation()
  const { data } = useAttachments(applicationId)
  const upload = useUploadAttachments(applicationId)
  const remove = useDeleteAttachment()
  const { confirm, confirmDialog } = useConfirm()

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    // The same file can be picked again after a failure.
    event.target.value = ''
    // A cancelled picker: nothing to upload, so no "uploaded" toast either.
    if (files.length) upload.mutate(files)
  }

  function onDelete(file: Attachment) {
    void confirm({
      title: t('applications.deleteFileConfirm', { name: file.original_name }),
      confirmLabel: t('confirm.delete'),
      destructive: true,
      onConfirm: () => remove.mutateAsync(file.id),
    })
  }

  return (
    <Card
      title={t('applications.files')}
      actions={
        <label className="btn cursor-pointer focus-within:ring-2 focus-within:ring-sky-600">
          {upload.isPending ? t('applications.uploadingFile') : t('applications.addFile')}
          <input type="file" multiple aria-label={t('applications.addFile')} className="sr-only" onChange={onPick} />
        </label>
      }
    >
      {confirmDialog}
      {data?.results.length ? (
        <ul className="space-y-2">
          {data.results.map((file) => (
            <li key={file.id} className="flex items-center gap-2">
              <a
                className="btn-link min-w-0 flex-1 truncate"
                href={file.download_url}
                download
                aria-label={t('applications.downloadFile', { name: file.original_name })}
              >
                {file.original_name}
              </a>
              <span className="shrink-0 text-xs text-slate-500">{formatFileSize(file.size)}</span>
              <button
                type="button"
                className="btn-link shrink-0 text-xs"
                aria-label={t('applications.deleteFile', { name: file.original_name })}
                onClick={() => onDelete(file)}
              >
                {t('common.delete')}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{t('applications.noFiles')}</Empty>
      )}
    </Card>
  )
}
