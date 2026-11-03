import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { addDaysIso, formatDate, formatDateTime, formatDayMonth, formatMonthRange, formatMonthYear, labelFor, todayIso } from './format'

describe('test time zone', () => {
  it('runs in the user zone (UTC-3), where UTC-midnight parsing would show the previous day', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toMatch(/Cordoba$/) // ICU may canonicalize to America/Cordoba
    expect(new Date(2026, 9, 27).getTimezoneOffset()).toBe(180)
  })
})

describe('formatDate', () => {
  it('formats ISO dates as dd/mm/yyyy in English', () => {
    expect(formatDate('2026-10-01')).toBe('01/10/2026')
  })

  it('formats ISO dates as dd/mm/yyyy in Spanish', async () => {
    await i18n.changeLanguage('es')
    expect(formatDate('2026-10-01')).toBe('01/10/2026')
  })

  it('does not shift a day in a zone west of UTC', () => {
    // new Date('2026-10-27') is UTC midnight, i.e. 26/10 21:00 in Córdoba.
    expect(formatDate('2026-10-27')).toBe('27/10/2026')
    expect(formatDate('2026-01-01')).toBe('01/01/2026')
  })

  it('returns a dash for empty values', () => {
    expect(formatDate(null)).toBe('—')
    expect(formatDate(undefined)).toBe('—')
    expect(formatDate('')).toBe('—')
  })
})

describe('formatDayMonth', () => {
  it('formats ISO dates as dd/mm in both languages', async () => {
    expect(formatDayMonth('2026-10-05')).toBe('05/10')
    await i18n.changeLanguage('es')
    expect(formatDayMonth('2026-10-27')).toBe('27/10')
  })
})

describe('formatMonthYear', () => {
  it('uses English month names', () => {
    expect(formatMonthYear('2020-01-01')).toBe('Jan 2020')
  })

  it('uses Argentine Spanish month names', async () => {
    await i18n.changeLanguage('es')
    expect(formatMonthYear('2020-01-01')).toBe('ene 2020')
  })

  it('does not shift to the previous month west of UTC', () => {
    expect(formatMonthYear('2026-11-01')).toBe('Nov 2026')
  })

  it('accepts an explicit language that overrides the UI language', async () => {
    await i18n.changeLanguage('es')
    expect(formatMonthYear('2020-01-01', 'en')).toBe('Jan 2020')
  })
})

describe('formatDateTime', () => {
  it('formats UTC datetimes as dd/mm/yyyy HH:mm in Córdoba time', async () => {
    expect(formatDateTime('2026-10-27T23:30:00Z')).toBe('27/10/2026 20:30')
    await i18n.changeLanguage('es')
    expect(formatDateTime('2026-10-28T02:05:00Z')).toBe('27/10/2026 23:05')
  })

  it('uses 24h time at midnight', () => {
    expect(formatDateTime('2026-10-27T03:00:00Z')).toBe('27/10/2026 00:00')
  })

  it('returns a dash for empty or invalid values', () => {
    expect(formatDateTime(null)).toBe('—')
    expect(formatDateTime('not a date')).toBe('—')
  })
})

describe('formatMonthRange', () => {
  it('renders an open-ended range as Present', () => {
    expect(formatMonthRange('2025-08-01', null)).toBe('Aug 2025 – Present')
  })

  it('renders a closed range', () => {
    expect(formatMonthRange('2024-01-01', '2024-06-30')).toBe('Jan 2024 – Jun 2024')
  })

  it('renders Spanish month names with the UI language', async () => {
    await i18n.changeLanguage('es')
    expect(formatMonthRange('2025-08-01', null)).toBe('ago 2025 – Actualidad')
  })

  it('accepts an explicit language that overrides the UI language', async () => {
    await i18n.changeLanguage('es')
    expect(formatMonthRange('2024-01-01', '2024-06-30', 'en')).toBe('Jan 2024 – Jun 2024')
  })
})

describe('labelFor', () => {
  it('maps a value to its label and falls back to the raw value', () => {
    const choices = [{ value: 'in_review', label: 'In review' }]
    expect(labelFor(choices, 'in_review')).toBe('In review')
    expect(labelFor(choices, 'unknown')).toBe('unknown')
  })
})

describe('todayIso / addDaysIso', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  // 01:30 UTC on Oct 28 is still Oct 27 in Córdoba (UTC-3). The browser runs in UTC here
  // (another zone, or a misconfigured clock), so its local date would already be the 28th.
  function at(instant: string) {
    vi.stubEnv('TZ', 'UTC') // Node applies a TZ change immediately
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(instant))
  }

  it("uses the user's zone (Córdoba), not the browser's", () => {
    at('2026-10-28T01:30:00Z')
    expect(new Date().getDate()).toBe(28) // the browser's own local date
    expect(todayIso()).toBe('2026-10-27')
  })

  it('adds days from the Córdoba date, across month ends', () => {
    at('2026-10-28T01:30:00Z')
    expect(addDaysIso(0)).toBe('2026-10-27')
    expect(addDaysIso(5)).toBe('2026-11-01')
    expect(addDaysIso(-27)).toBe('2026-09-30')
  })

  it('moves to the next day at Córdoba midnight', () => {
    at('2026-10-28T02:59:59Z')
    expect(todayIso()).toBe('2026-10-27')
    vi.setSystemTime(new Date('2026-10-28T03:00:00Z'))
    expect(todayIso()).toBe('2026-10-28')
  })
})
