import { describe, expect, it } from 'vitest'
import { makeApplication } from '../../../test/fixtures'
import { emptyForm, fromApplication, toPayload } from './form'

const choice = (value: string, is_default = false) => ({ value, is_default })
const choices = {
  status: [choice('draft'), choice('applied', true)],
  source: [choice('linkedin', true)],
  stage_reached: [choice('none', true)],
}

describe('emptyForm', () => {
  it('presets each catalog default and today as the application date', () => {
    expect(emptyForm(choices, '2026-11-03')).toMatchObject({
      status: 'applied',
      source: 'linkedin',
      stage_reached: 'none',
      applied_at: '2026-11-03',
      contacts: [],
      next_action: '',
    })
  })

  it('leaves a catalog blank when it has no default (or is not loaded)', () => {
    expect(emptyForm({ ...choices, status: [choice('draft')] }, '2026-11-03').status).toBe('')
    expect(emptyForm(undefined, '2026-11-03')).toMatchObject({ status: '', source: '', stage_reached: '' })
  })
})

describe('fromApplication / toPayload', () => {
  it('round-trips an application through the form', () => {
    const app = makeApplication({ contacts: [3, 4], cv_variant: 7, next_action: 'Call', next_action_due: '2026-11-05' })
    expect(toPayload(fromApplication(app))).toEqual({
      company: 10,
      position_title: 'Backend Engineer',
      job_url: '',
      source: 'linkedin',
      status: 'applied',
      stage_reached: 'cv_screening',
      applied_at: '2026-10-01',
      last_contact_at: '2026-10-10',
      salary_expectation: '',
      salary_min: null,
      salary_max: null,
      salary_currency: '',
      salary_period: '',
      work_mode: '',
      location: '',
      seniority: '',
      job_description: '',
      contacts: [3, 4],
      cv_variant: 7,
      notes: '',
      next_action: 'Call',
      next_action_due: '2026-11-05',
    })
  })

  it('sends empty dates and no CV variant as null and trims the next step', () => {
    const form = { ...fromApplication(makeApplication()), applied_at: '', last_contact_at: '', cv_variant: '', next_action: '  ', next_action_due: '' }
    expect(toPayload(form)).toMatchObject({ applied_at: null, last_contact_at: null, cv_variant: null, next_action: '', next_action_due: null })
  })

  it('round-trips the posting data', () => {
    const app = makeApplication({
      salary_min: '2000.00',
      salary_max: '2800.50',
      salary_currency: 'USD',
      salary_period: 'monthly',
      work_mode: 'remote',
      location: 'Córdoba',
      seniority: 'senior',
      job_description: 'Line one\nLine two',
    })
    const form = fromApplication(app)
    expect(form).toMatchObject({ salary_min: '2000.00', salary_max: '2800.50', work_mode: 'remote' })
    expect(toPayload(form)).toMatchObject({
      salary_min: '2000.00',
      salary_max: '2800.50',
      salary_currency: 'USD',
      salary_period: 'monthly',
      work_mode: 'remote',
      location: 'Córdoba',
      seniority: 'senior',
      job_description: 'Line one\nLine two',
    })
  })

  it('sends blank salary amounts as null and trims typed ones', () => {
    const form = { ...fromApplication(makeApplication()), salary_min: ' 1500 ', salary_max: '  ' }
    expect(toPayload(form)).toMatchObject({ salary_min: '1500', salary_max: null })
  })

  it('sends a decimal comma as a dot', () => {
    const form = { ...fromApplication(makeApplication()), salary_min: '1500,5', salary_max: '2000,75' }
    expect(toPayload(form)).toMatchObject({ salary_min: '1500.5', salary_max: '2000.75' })
  })

  it('starts a new form with empty posting data', () => {
    expect(emptyForm(choices, '2026-11-03')).toMatchObject({
      salary_min: '',
      salary_max: '',
      salary_currency: '',
      salary_period: '',
      work_mode: '',
      location: '',
      seniority: '',
      job_description: '',
    })
  })

  it('leaves out a blank catalog key so the backend default applies', () => {
    const payload = toPayload({ ...fromApplication(makeApplication()), status: '', source: '' })
    expect(payload).not.toHaveProperty('status')
    expect(payload).not.toHaveProperty('source')
    expect(payload).toHaveProperty('stage_reached', 'cv_screening')
  })
})
