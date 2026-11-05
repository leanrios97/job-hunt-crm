import { useTranslation } from 'react-i18next'
import type { Option } from '../../../../shared/lib'
import { CURRENCIES, SALARY_PERIODS, SENIORITIES, WORK_MODES, type Seniority, type WorkMode } from '../../model/posting'

/** The posting's fixed choices as select options, labelled in the UI language. */
export function usePostingOptions(): Record<'salary_currency' | 'salary_period' | 'work_mode' | 'seniority', Option[]> {
  const { t } = useTranslation()
  return {
    salary_currency: CURRENCIES.map((value) => ({ value, label: value })),
    salary_period: SALARY_PERIODS.map((value) => ({ value, label: t(`applications.posting.periods.${value}`) })),
    work_mode: WORK_MODES.map((value) => ({ value, label: t(`applications.posting.workModes.${value}`) })),
    seniority: SENIORITIES.map((value) => ({ value, label: t(`applications.posting.seniorities.${value}`) })),
  }
}

/** Labels of a stored work mode / seniority; null when the posting does not say. */
export function usePostingLabels() {
  const { t } = useTranslation()
  return {
    workMode: (value: WorkMode | '') => (value ? t(`applications.posting.workModes.${value}`) : null),
    seniority: (value: Seniority | '') => (value ? t(`applications.posting.seniorities.${value}`) : null),
  }
}
