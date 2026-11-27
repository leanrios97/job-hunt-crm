import { describe, expect, it } from 'vitest'
import { newProspectPath } from './links'

describe('newProspectPath', () => {
  it('opens the prospect form for the contact and their company', () => {
    expect(newProspectPath({ id: 7, company: 3 })).toBe('/prospects/new?company=3&contact=7')
  })

  it('leaves the company out for a contact without one', () => {
    expect(newProspectPath({ id: 7, company: null })).toBe('/prospects/new?contact=7')
  })
})
