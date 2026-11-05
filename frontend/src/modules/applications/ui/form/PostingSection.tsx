import { useTranslation } from 'react-i18next'
import { Card, SelectField, TextAreaField, TextField } from '../../../../shared/ui'
import type { ApplicationFormState } from '../../model/form'
import { usePostingOptions } from '../posting/options'

type Props = {
  form: ApplicationFormState
  errors: Record<string, string | undefined>
  set: <K extends keyof ApplicationFormState>(key: K, value: ApplicationFormState[K]) => void
}

/** "Posting details": what the job ad offers (range, work mode, location, seniority, description). */
export function PostingSection({ form, errors, set }: Props) {
  const { t } = useTranslation()
  const options = usePostingOptions()
  const amount = { type: 'number', inputMode: 'decimal', min: 0, step: 'any' } as const

  return (
    <Card title={t('applications.posting.section')}>
      <div className="grid gap-3 md:grid-cols-4">
        <TextField
          {...amount}
          label={t('applications.posting.salaryMin')}
          value={form.salary_min}
          error={errors.salary_min}
          onChange={(e) => set('salary_min', e.target.value)}
        />
        <TextField
          {...amount}
          label={t('applications.posting.salaryMax')}
          value={form.salary_max}
          error={errors.salary_max}
          onChange={(e) => set('salary_max', e.target.value)}
        />
        <SelectField
          label={t('applications.posting.currency')}
          emptyLabel="—"
          options={options.salary_currency}
          value={form.salary_currency}
          error={errors.salary_currency}
          onChange={(e) => set('salary_currency', e.target.value as ApplicationFormState['salary_currency'])}
        />
        <SelectField
          label={t('applications.posting.period')}
          emptyLabel="—"
          options={options.salary_period}
          value={form.salary_period}
          error={errors.salary_period}
          onChange={(e) => set('salary_period', e.target.value as ApplicationFormState['salary_period'])}
        />
        <SelectField
          label={t('applications.posting.workMode')}
          emptyLabel="—"
          options={options.work_mode}
          value={form.work_mode}
          error={errors.work_mode}
          onChange={(e) => set('work_mode', e.target.value as ApplicationFormState['work_mode'])}
        />
        <TextField
          className="md:col-span-2"
          label={t('common.location')}
          value={form.location}
          error={errors.location}
          onChange={(e) => set('location', e.target.value)}
        />
        <SelectField
          label={t('applications.posting.seniority')}
          emptyLabel="—"
          options={options.seniority}
          value={form.seniority}
          error={errors.seniority}
          onChange={(e) => set('seniority', e.target.value as ApplicationFormState['seniority'])}
        />
        <TextAreaField
          className="md:col-span-4"
          label={t('applications.posting.jobDescription')}
          rows={6}
          value={form.job_description}
          error={errors.job_description}
          onChange={(e) => set('job_description', e.target.value)}
        />
      </div>
    </Card>
  )
}
