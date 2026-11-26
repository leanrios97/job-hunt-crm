import { useTranslation } from 'react-i18next'
import { PHASES, type Phase } from '../model/types'

/** The interview phases in order: done ones, the current one (aria-current) and the rest. */
export function PhaseStepper({ phase }: { phase: Phase }) {
  const { t } = useTranslation()
  const current = PHASES.indexOf(phase)
  return (
    <ol aria-label={t('interview.progress')} className="flex flex-wrap gap-1.5">
      {PHASES.map((step, index) => {
        const state = index < current ? 'complete' : index === current ? 'current' : 'upcoming'
        const style = {
          complete: 'border-accent/30 bg-accent-soft text-accent-text',
          current: 'border-accent bg-accent font-semibold text-accent-ink',
          upcoming: 'border-line bg-surface text-ink-3',
        }[state]
        return (
          <li
            key={step}
            aria-current={state === 'current' ? 'step' : undefined}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs ${style}`}
          >
            <span aria-hidden="true">{index + 1}.</span>
            <span>{t(`interview.phases.${step}`)}</span>
            <span className="sr-only">({t(`interview.phaseStatus.${state}`)})</span>
          </li>
        )
      })}
    </ol>
  )
}
