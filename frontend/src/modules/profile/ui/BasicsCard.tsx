import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors, unmappedErrors } from '../../../shared/api'
import { safeHref } from '../../../shared/lib'
import { Drawer, ErrorMessage, TextAreaField, TextField } from '../../../shared/ui'
import { useSaveProfile } from '../hooks'
import type { Profile, ProfileBasics } from '../model/types'
import { useDiscardGuard } from './useDiscardGuard'

const BASIC_KEYS: (keyof ProfileBasics)[] = ['full_name', 'headline', 'email', 'phone', 'location', 'linkedin_url', 'github_url', 'portfolio_url', 'summary']

const displayUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

const basicsOf = (profile: Profile) => Object.fromEntries(BASIC_KEYS.map((k) => [k, profile[k] ?? ''])) as unknown as ProfileBasics

/** The CV header as it will print (name, headline, contacts, summary), edited in a drawer. */
export function BasicsCard({ id, profile }: { id: string; profile: Profile }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const contacts = [profile.email, profile.phone, profile.location].filter(Boolean)
  const links = [profile.linkedin_url, profile.github_url, profile.portfolio_url].filter(Boolean)
  const blank = !profile.full_name && !profile.headline && !contacts.length

  return (
    <section id={id} aria-label={t('profile.basics')} className="card scroll-mt-28 overflow-hidden lg:scroll-mt-20">
      <div className="border-l-4 border-sky-700 px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {blank ? (
              <>
                <h2 className="text-base font-semibold text-slate-900">{t('profile.basics')}</h2>
                <p className="mt-1 text-sm text-slate-600">{t('profile.basicsEmpty')}</p>
              </>
            ) : (
              <>
                <h2 className="text-xl font-semibold tracking-tight text-slate-900">{profile.full_name || t('profile.basics')}</h2>
                {profile.headline && <p className="mt-0.5 text-sm text-slate-700">{profile.headline}</p>}
                {(contacts.length > 0 || links.length > 0) && (
                  <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                    {contacts.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                    {links.map((l) => {
                      const href = safeHref(l)
                      return (
                        <li key={l}>
                          {href ? (
                            <a href={href} target="_blank" rel="noreferrer" className="text-sky-700 hover:underline">
                              {displayUrl(l)}
                            </a>
                          ) : (
                            displayUrl(l)
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
          <button type="button" className={`btn ${blank ? 'btn-primary' : ''}`} onClick={() => setEditing(true)}>
            {t('profile.editBasics')}
          </button>
        </div>
        <div className="mt-3 border-t border-slate-100 pt-3">
          <h3 className="field-label">{t('profile.summary')}</h3>
          {profile.summary ? (
            <p className="max-w-prose text-sm whitespace-pre-line text-slate-800">{profile.summary}</p>
          ) : (
            <p className="text-sm text-slate-500">{t('profile.noSummary')}</p>
          )}
        </div>
      </div>
      {editing && <BasicsDrawer profile={profile} onClose={() => setEditing(false)} />}
    </section>
  )
}

function BasicsDrawer({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const { t } = useTranslation()
  const formId = useId()
  const save = useSaveProfile()
  const errors = fieldErrors(save.error)
  const [initial] = useState(() => basicsOf(profile))
  const [form, setForm] = useState<ProfileBasics>(initial)
  const dirty = BASIC_KEYS.some((k) => form[k] !== initial[k])
  const { requestClose, confirmDialog } = useDiscardGuard(dirty, onClose)
  const set = (k: keyof ProfileBasics) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const field = (k: keyof ProfileBasics) => ({ value: form[k], onChange: set(k), error: errors[k] })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(form, { onSuccess: onClose })
  }

  return (
    <Drawer
      title={t('profile.editBasics')}
      onClose={requestClose}
      footer={
        <>
          <button type="submit" form={formId} className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('profile.saveBasics')}
          </button>
          <button type="button" className="btn" onClick={requestClose}>
            {t('common.cancel')}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <TextField className="sm:col-span-2" label={t('common.fullName')} {...field('full_name')} />
        <TextField className="sm:col-span-2" label={t('profile.headline')} {...field('headline')} />
        <TextField label={t('common.email')} type="email" {...field('email')} />
        <TextField label={t('common.phone')} type="tel" {...field('phone')} />
        <TextField className="sm:col-span-2" label={t('common.location')} {...field('location')} />
        <TextField className="sm:col-span-2" label={t('common.linkedinUrl')} type="url" {...field('linkedin_url')} />
        <TextField label={t('profile.githubUrl')} type="url" {...field('github_url')} />
        <TextField label={t('profile.portfolioUrl')} type="url" {...field('portfolio_url')} />
        <TextAreaField className="sm:col-span-2" rows={7} label={t('profile.summary')} hint={t('profile.summaryHint')} {...field('summary')} />
        <div className="sm:col-span-2">
          <ErrorMessage error={unmappedErrors(save.error, BASIC_KEYS)} />
        </div>
      </form>
      {confirmDialog}
    </Drawer>
  )
}
