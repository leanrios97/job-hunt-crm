import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { todayIso, useTodayDefault } from '../../../../shared/lib'
import { SelectField, TextField } from '../../../../shared/ui'
import { useProspectTransition } from '../../hooks'
import { availableActions, MANUAL_CLOSE_REASONS, needsDate, stepActions, TRANSITION_PATHS, type ProspectTransition } from '../../model/cadence'
import type { Prospect } from '../../model/types'
import { ConvertDialog } from './ConvertDialog'
import { Section } from './Section'

const STEP_LABELS = {
  markSent: 'prospects.actions.markSent',
  logFollowUp: 'prospects.actions.logFollowUp',
  gotReply: 'prospects.actions.gotReply',
  call: 'prospects.actions.call',
} as const

/** Quick actions for the current status, with one shared date (today unless changed). */
export function ActionsCard({ prospect }: { prospect: Prospect }) {
  const { t } = useTranslation()
  const transition = useProspectTransition(prospect.id)
  const date = useTodayDefault()
  const [closeReason, setCloseReason] = useState('')
  const [converting, setConverting] = useState(false)
  const actions = availableActions(prospect)
  const steps = stepActions(actions)
  const usesDate = actions.some(needsDate)

  const run = (action: ProspectTransition, extra: { close_reason?: string } = {}) =>
    transition.mutate({ path: TRANSITION_PATHS[action], data: { date: date.resolve(), ...extra } }, { onSuccess: date.reset })

  return (
    <Section title={t('prospects.actions.title')}>
      <div className="space-y-3">
        {prospect.status === 'closed' && prospect.close_reason && (
          <p className="text-sm font-medium text-slate-700">
            {t('prospects.actions.closedAs', { reason: t(`prospects.closeReasons.${prospect.close_reason}`) })}
          </p>
        )}
        {prospect.application !== null && (
          <Link className="btn" to={`/applications/${prospect.application}`}>
            {t('prospects.actions.viewApplication')}
          </Link>
        )}
        {actions.length === 0 && prospect.application === null && <p className="text-sm text-slate-500">{t('prospects.actions.none')}</p>}

        {usesDate && (
          <TextField
            label={t('prospects.actions.date')}
            type="date"
            required
            max={todayIso()}
            hint={t('prospects.actions.dateHint')}
            value={date.value}
            onChange={(e) => date.set(e.target.value)}
          />
        )}
        {steps.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {steps.map((action, i) => (
              <button
                key={action}
                type="button"
                className={`btn ${i === 0 ? 'btn-primary' : ''}`}
                disabled={transition.isPending || !date.value}
                onClick={() => run(action)}
              >
                {t(STEP_LABELS[action])}
              </button>
            ))}
          </div>
        )}
        {actions.includes('close') && (
          <div className="flex flex-wrap items-end gap-2">
            <SelectField
              className="min-w-40 flex-1"
              label={t('prospects.actions.closeReason')}
              emptyLabel="—"
              options={MANUAL_CLOSE_REASONS.map((r) => ({ value: r, label: t(`prospects.closeReasons.${r}`) }))}
              value={closeReason}
              onChange={(e) => setCloseReason(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={transition.isPending || !closeReason || !date.value}
              onClick={() => run('close', { close_reason: closeReason })}
            >
              {t('prospects.actions.close')}
            </button>
          </div>
        )}
        {actions.includes('convert') && (
          <button type="button" className="btn" onClick={() => setConverting(true)}>
            {t('prospects.actions.convert')}
          </button>
        )}
      </div>
      {converting && <ConvertDialog prospect={prospect} onClose={() => setConverting(false)} />}
    </Section>
  )
}
