import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ModuleTabs, type ModuleTab } from './ModuleTabs'

const TABS: ModuleTab[] = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/metrics', label: 'Metrics' },
]

function Location() {
  return <output data-testid="path">{useLocation().pathname}</output>
}

function renderTabs(path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ModuleTabs label="Home" tabs={TABS} />
      <Location />
    </MemoryRouter>,
  )
}

describe('ModuleTabs', () => {
  it('is a labelled navigation of links, not a tablist', () => {
    renderTabs()
    const nav = screen.getByRole('navigation', { name: 'Home' })
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['Dashboard', 'Metrics'])
    expect(within(nav).getByRole('link', { name: 'Metrics' })).toHaveAttribute('href', '/metrics')
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
  })

  it('marks only the current route with aria-current="page"', () => {
    renderTabs('/metrics')
    expect(screen.getByRole('link', { name: 'Metrics' })).toHaveAttribute('aria-current', 'page')
    // "/" matches exactly, so it is not current on /metrics.
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
  })

  it('navigates to the tab route on click', async () => {
    const user = userEvent.setup()
    renderTabs()
    await user.click(screen.getByRole('link', { name: 'Metrics' }))
    expect(screen.getByTestId('path')).toHaveTextContent('/metrics')
    expect(screen.getByRole('link', { name: 'Metrics' })).toHaveAttribute('aria-current', 'page')
  })
})
