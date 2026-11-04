import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { formatDate } from '../../../../shared/lib'
import type { Prospect } from '../../model/types'
import { Section } from './Section'

export function DetailsCard({ prospect: p }: { prospect: Prospect }) {
  const { t } = useTranslation()
  return (
    <Section title={t('prospects.details')}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <Row label={t('common.company')}>
          <Link className="btn-link" to={`/companies/${p.company}`}>
            {p.company_name}
          </Link>
        </Row>
        <Row label={t('common.contact')}>
          {p.contact_detail ? (
            <>
              <Link className="btn-link" to={`/contacts/${p.contact_detail.id}`}>
                {p.contact_detail.full_name}
              </Link>
              {p.contact_detail.role && <span className="text-slate-500"> · {p.contact_detail.role}</span>}
            </>
          ) : (
            '—'
          )}
        </Row>
        <Row label={t('prospects.segment')}>{t(`prospects.segments.${p.segment}`)}</Row>
        <Row label={t('prospects.channel')}>{t(`prospects.channels.${p.channel}`)}</Row>
        <Row label={t('prospects.language')}>{t(`prospects.languages.${p.language}`)}</Row>
        <Row label={t('prospects.sentAt')}>{formatDate(p.sent_at)}</Row>
        <Row label={t('prospects.followUp1At')}>{formatDate(p.follow_up_1_at)}</Row>
        <Row label={t('prospects.followUp2At')}>{formatDate(p.follow_up_2_at)}</Row>
        {p.application !== null && (
          <Row label={t('prospects.application')}>
            <Link className="btn-link" to={`/applications/${p.application}`}>
              {p.application_title}
            </Link>
          </Row>
        )}
      </dl>
      {p.hook && <Block label={t('prospects.hook')}>{p.hook}</Block>}
      {p.message && <Block label={t('prospects.message')}>{p.message}</Block>}
      {p.notes && <Block label={t('common.notes')}>{p.notes}</Block>}
    </Section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd>{children}</dd>
    </>
  )
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="whitespace-pre-line text-slate-700">{children}</p>
    </div>
  )
}
