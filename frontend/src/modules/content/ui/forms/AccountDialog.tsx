import { useState } from 'react'
import { toast } from '../../../../shared/feedback'
import type { Id } from '../../../../shared/api'
import { SelectField, TextField } from '../../../../shared/ui'
import { content } from '../../hooks'
import { translate, useContentT } from '../../i18n'
import { localizeErrors } from '../../model/errors'
import { PLATFORMS, type Account, type Platform } from '../../model/types'
import { FormDialog } from '../common/FormDialog'

/** Creates an account of the project (platform + handle) or edits the given one. */
export function AccountDialog({ projectId, account, onClose }: { projectId: Id; account?: Account; onClose: () => void }) {
  const t = useContentT()
  const save = content.accounts.useSave()
  const [platform, setPlatform] = useState<Platform>(account?.platform ?? 'instagram')
  const [handle, setHandle] = useState(account?.handle ?? '')
  const [url, setUrl] = useState(account?.url ?? '')
  const errors = localizeErrors(save.error)

  const submit = () =>
    save.mutate(
      { id: account?.id, data: { project: projectId, platform, handle: handle.trim(), url: url.trim() } },
      {
        onSuccess: () => {
          toast.success(translate('toasts.accountSaved'))
          onClose()
        },
      },
    )

  return (
    <FormDialog title={account ? t('accounts.edit') : t('accounts.new')} onClose={onClose} onSubmit={submit} pending={save.isPending} errors={errors}>
      <SelectField
        label={t('fields.platform')}
        value={platform}
        error={errors.fields.platform}
        options={PLATFORMS.map((p) => ({ value: p, label: t(`platforms.${p}`) }))}
        onChange={(e) => setPlatform(e.target.value as Platform)}
      />
      <TextField label={t('fields.handle')} required data-autofocus maxLength={200} value={handle} error={errors.fields.handle} onChange={(e) => setHandle(e.target.value)} />
      <TextField label={t('fields.url')} type="url" value={url} error={errors.fields.url} placeholder="https://" onChange={(e) => setUrl(e.target.value)} />
    </FormDialog>
  )
}
