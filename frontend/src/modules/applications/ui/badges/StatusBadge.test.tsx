import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeChoices, makeStatusChoice } from '../../../../test/fixtures'
import { renderWithChoices } from '../../../../test/render'
import { NextActionIndicator, StaleIndicator, StatusBadge } from './StatusBadge'

afterEach(() => vi.unstubAllGlobals())

describe('StatusBadge', () => {
  it('renders the human label for a status', async () => {
    renderWithChoices(<StatusBadge status="in_review" />)
    expect(await screen.findByText('In review')).toBeInTheDocument()
  })

  it('uses the color configured for the status', async () => {
    renderWithChoices(<StatusBadge status="rejected" />)
    await waitFor(() => expect(screen.getByText('Rejected').className).toMatch(/red/))
  })

  it('renders a user-created status with its label and color', async () => {
    const choices = makeChoices()
    choices.status.push(makeStatusChoice('on_hold', 'orange', { label: 'On hold' }))
    renderWithChoices(<StatusBadge status="on_hold" />, choices)
    await waitFor(() => expect(screen.getByText('On hold').className).toMatch(/orange/))
  })

  it('falls back to the raw key and a neutral tone for an unknown status', async () => {
    renderWithChoices(<StatusBadge status="mystery" />)
    expect((await screen.findByText('mystery')).className).toMatch(/slate/)
  })
})

describe('StaleIndicator', () => {
  it('shows days without contact when stale', () => {
    render(<StaleIndicator isStale days={21} />)
    expect(screen.getByRole('img', { name: /no contact for 21 days/i })).toBeInTheDocument()
  })

  it('renders nothing when not stale', () => {
    const { container } = render(<StaleIndicator isStale={false} days={3} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('NextActionIndicator', () => {
  it('flags an overdue next step with an accessible label', () => {
    render(<NextActionIndicator application={{ next_action: 'Call Ana', next_action_due: '2026-10-20', next_action_overdue: true, next_action_due_today: false }} />)
    const badge = screen.getByRole('img', { name: 'Next step overdue: Call Ana (due 20/10/2026)' })
    expect(badge).toHaveTextContent('Overdue')
  })

  it('flags a next step due today', () => {
    render(<NextActionIndicator application={{ next_action: 'Call Ana', next_action_due: '2026-10-27', next_action_overdue: false, next_action_due_today: true }} />)
    expect(screen.getByRole('img', { name: 'Next step due today: Call Ana' })).toHaveTextContent('Today')
  })

  it('renders nothing for a future or missing next step', () => {
    const { container } = render(
      <NextActionIndicator application={{ next_action: 'Call Ana', next_action_due: '2026-12-01', next_action_overdue: false, next_action_due_today: false }} />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})

describe('StatusBadge translations', () => {
  it('translates the status label into Spanish', async () => {
    const { default: i18n } = await import('../../../../shared/i18n')
    await i18n.changeLanguage('es')
    renderWithChoices(<StatusBadge status="in_review" />)
    expect(await screen.findByText('En revisión')).toBeInTheDocument()
  })
})
