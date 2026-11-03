import { useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { education, experiences, projects, skills, useProfile, useSaveProfile } from '../api/hooks'
import type { TFunction } from 'i18next'
import type { Profile, ProfileBasics } from '../api/types'
import { SectionEditor, type FieldDef } from '../components/SectionEditor'
import { Card, ErrorMessage, Loading, PageHeader, TextAreaField, TextField } from '../components/ui'
import { formatMonthRange } from '../lib/format'

function buildFields(t: TFunction) {
  const order: FieldDef = { name: 'order', label: t('profile.fields.order'), type: 'number', hint: t('profile.fields.orderHint') }
  return {
    experience: [
      { name: 'role', label: t('profile.fields.role'), required: true },
      { name: 'company', label: t('profile.fields.company'), required: true },
      { name: 'location', label: t('profile.fields.location') },
      order,
      { name: 'start_date', label: t('profile.fields.startDate'), type: 'date', required: true },
      { name: 'end_date', label: t('profile.fields.endDate'), type: 'date', hint: t('profile.fields.endDateHint') },
      { name: 'description', label: t('profile.fields.description'), type: 'textarea' },
      { name: 'highlights', label: t('profile.fields.highlights'), type: 'textarea', hint: t('profile.fields.highlightsHint') },
    ] satisfies FieldDef[],
    education: [
      { name: 'degree', label: t('profile.fields.degree'), required: true },
      { name: 'institution', label: t('profile.fields.institution'), required: true },
      { name: 'start_date', label: t('profile.fields.startDate'), type: 'date' },
      { name: 'end_date', label: t('profile.fields.endDate'), type: 'date' },
      order,
    ] satisfies FieldDef[],
    skill: [
      { name: 'name', label: t('profile.fields.skill'), required: true },
      { name: 'category', label: t('profile.fields.category'), hint: t('profile.fields.categoryHint') },
      { name: 'level', label: t('profile.fields.level') },
      order,
    ] satisfies FieldDef[],
    project: [
      { name: 'name', label: t('profile.fields.name'), required: true },
      { name: 'url', label: t('profile.fields.url'), type: 'url' },
      { name: 'tech', label: t('profile.fields.tech'), wide: true },
      { name: 'description', label: t('profile.fields.description'), type: 'textarea' },
      order,
    ] satisfies FieldDef[],
  }
}

export function ProfilePage() {
  const { t } = useTranslation()
  const fields = useMemo(() => buildFields(t), [t])
  const { data: profile, isLoading, error } = useProfile()
  const saveExp = experiences.useSave()
  const delExp = experiences.useDelete()
  const saveEdu = education.useSave()
  const delEdu = education.useDelete()
  const saveSkill = skills.useSave()
  const delSkill = skills.useDelete()
  const saveProj = projects.useSave()
  const delProj = projects.useDelete()

  if (isLoading) return <Loading />
  if (error || !profile) return <ErrorMessage error={error} />

  return (
    <>
      <PageHeader title={t('profile.title')} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={t('profile.basics')} className="xl:col-span-2">
          <BasicsForm key={profile.updated_at} profile={profile} />
        </Card>
        <Card title={t('profile.experience', { count: profile.experiences.length })}>
          <SectionEditor
            items={profile.experiences}
            fields={fields.experience}
            save={saveExp}
            onDelete={(id) => delExp.mutate(id)}
            addLabel={t('profile.addExperience')}
            summary={(e) => (
              <>
                <p className="font-medium">
                  {e.role} — {e.company}
                </p>
                <p className="text-xs text-slate-500">
                  {formatMonthRange(e.start_date, e.end_date)} · {t('profile.highlightsCount', { count: e.highlight_list.length })}
                </p>
              </>
            )}
          />
        </Card>
        <Card title={t('profile.projects', { count: profile.projects.length })}>
          <SectionEditor
            items={profile.projects}
            fields={fields.project}
            save={saveProj}
            onDelete={(id) => delProj.mutate(id)}
            addLabel={t('profile.addProject')}
            summary={(p) => (
              <>
                <p className="font-medium">{p.name}</p>
                <p className="truncate text-xs text-slate-500">{p.tech}</p>
              </>
            )}
          />
        </Card>
        <Card title={t('profile.skills', { count: profile.skills.length })}>
          <SectionEditor
            items={profile.skills}
            fields={fields.skill}
            save={saveSkill}
            onDelete={(id) => delSkill.mutate(id)}
            addLabel={t('profile.addSkill')}
            summary={(s) => (
              <p>
                <span className="font-medium">{s.name}</span>
                <span className="text-xs text-slate-500"> · {s.category || t('profile.uncategorized')}{s.level && ` · ${s.level}`}</span>
              </p>
            )}
          />
        </Card>
        <Card title={t('profile.education', { count: profile.education.length })}>
          <SectionEditor
            items={profile.education}
            fields={fields.education}
            save={saveEdu}
            onDelete={(id) => delEdu.mutate(id)}
            addLabel={t('profile.addEducation')}
            summary={(ed) => (
              <>
                <p className="font-medium">{ed.degree}</p>
                <p className="text-xs text-slate-500">
                  {ed.institution} {formatMonthRange(ed.start_date, ed.end_date)}
                </p>
              </>
            )}
          />
        </Card>
      </div>
    </>
  )
}

const BASIC_KEYS: (keyof ProfileBasics)[] = [
  'full_name',
  'headline',
  'email',
  'phone',
  'location',
  'linkedin_url',
  'github_url',
  'portfolio_url',
  'summary',
]

function BasicsForm({ profile }: { profile: Profile }) {
  const { t } = useTranslation()
  const save = useSaveProfile()
  const [form, setForm] = useState<ProfileBasics>(
    Object.fromEntries(BASIC_KEYS.map((k) => [k, profile[k] ?? ''])) as unknown as ProfileBasics,
  )
  const set = (k: keyof ProfileBasics) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(form)
  }
  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-3">
      <TextField label={t('common.fullName')} value={form.full_name} onChange={set('full_name')} />
      <TextField className="md:col-span-2" label={t('profile.headline')} value={form.headline} onChange={set('headline')} />
      <TextField label={t('common.email')} type="email" value={form.email} onChange={set('email')} />
      <TextField label={t('common.phone')} type="tel" value={form.phone} onChange={set('phone')} />
      <TextField label={t('common.location')} value={form.location} onChange={set('location')} />
      <TextField label={t('common.linkedinUrl')} type="url" value={form.linkedin_url} onChange={set('linkedin_url')} />
      <TextField label={t('profile.githubUrl')} type="url" value={form.github_url} onChange={set('github_url')} />
      <TextField label={t('profile.portfolioUrl')} type="url" value={form.portfolio_url} onChange={set('portfolio_url')} />
      <TextAreaField className="md:col-span-3" rows={5} label={t('profile.summary')} hint={t('profile.summaryHint')} value={form.summary} onChange={set('summary')} />
      <div className="flex items-center gap-3 md:col-span-3">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('profile.saveBasics')}
        </button>
        {save.isSuccess && <span role="status" className="text-xs text-emerald-700">{t('common.saved')}</span>}
        <ErrorMessage error={save.error} />
      </div>
    </form>
  )
}
