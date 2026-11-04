import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import { Tabs, type TabItem } from './Tabs'

const TABS: TabItem[] = [
  { id: 'general', label: 'General', content: <p>General panel</p> },
  { id: 'statuses', label: 'Statuses', content: <p>Statuses panel</p> },
  { id: 'sources', label: 'Sources', content: <p>Sources panel</p> },
]

function Location() {
  const { search } = useLocation()
  return <output data-testid="search">{search}</output>
}

function renderTabs(initial = '/settings', props: Partial<Parameters<typeof Tabs>[0]> = {}) {
  render(
    <MemoryRouter initialEntries={[initial]}>
      <Tabs label="Settings sections" tabs={TABS} {...props} />
      <Location />
    </MemoryRouter>,
  )
}

const tab = (name: string) => screen.getByRole('tab', { name })

describe('Tabs', () => {
  it('renders a labelled tablist with the first tab selected by default', () => {
    renderTabs()
    expect(screen.getByRole('tablist', { name: 'Settings sections' })).toBeInTheDocument()
    expect(screen.getAllByRole('tab')).toHaveLength(3)
    expect(tab('General')).toHaveAttribute('aria-selected', 'true')
    expect(tab('Statuses')).toHaveAttribute('aria-selected', 'false')
  })

  it('links each tab to its panel and shows only the active panel', () => {
    renderTabs()
    const panel = screen.getByRole('tabpanel', { name: 'General' })
    expect(tab('General')).toHaveAttribute('aria-controls', panel.id)
    expect(panel).toHaveTextContent('General panel')
    expect(screen.queryByText('Statuses panel')).not.toBeInTheDocument()
    expect(panel).toHaveAttribute('tabindex', '0')
  })

  it('uses a roving tabindex: only the active tab is in the tab order', () => {
    renderTabs()
    expect(tab('General')).toHaveAttribute('tabindex', '0')
    expect(tab('Statuses')).toHaveAttribute('tabindex', '-1')
    expect(tab('Sources')).toHaveAttribute('tabindex', '-1')
  })

  it('activates a tab on click and writes it to ?tab=', async () => {
    const user = userEvent.setup()
    renderTabs()
    await user.click(tab('Statuses'))
    expect(tab('Statuses')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Statuses panel')
    expect(screen.getByTestId('search')).toHaveTextContent('?tab=statuses')
  })

  it('reads the initial tab from the URL', () => {
    renderTabs('/settings?tab=sources')
    expect(tab('Sources')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Sources panel')
  })

  it('falls back to the first tab for an unknown ?tab= value', () => {
    renderTabs('/settings?tab=nope')
    expect(tab('General')).toHaveAttribute('aria-selected', 'true')
  })

  it('keeps other query parameters when switching tabs', async () => {
    const user = userEvent.setup()
    renderTabs('/settings?page=2')
    await user.click(tab('Sources'))
    const search = new URLSearchParams(screen.getByTestId('search').textContent!)
    expect(search.get('page')).toBe('2')
    expect(search.get('tab')).toBe('sources')
  })

  it('moves with the arrow keys, wrapping around, and Home/End jump to the ends', async () => {
    const user = userEvent.setup()
    renderTabs()
    await user.click(tab('General'))
    await user.keyboard('{ArrowRight}')
    expect(tab('Statuses')).toHaveFocus()
    expect(tab('Statuses')).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(tab('General')).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(tab('Sources')).toHaveFocus()
    await user.keyboard('{Home}')
    expect(tab('General')).toHaveFocus()
    await user.keyboard('{End}')
    expect(tab('Sources')).toHaveFocus()
    expect(screen.getByTestId('search')).toHaveTextContent('?tab=sources')
  })

  it('moves from the focused tab, not only from the selected one', async () => {
    const user = userEvent.setup()
    renderTabs()
    tab('Sources').focus()
    await user.keyboard('{ArrowLeft}')
    expect(tab('Statuses')).toHaveFocus()
    expect(tab('Statuses')).toHaveAttribute('aria-selected', 'true')
  })

  it('supports a custom URL parameter', async () => {
    const user = userEvent.setup()
    renderTabs('/profile', { param: 'section' })
    await user.click(tab('Sources'))
    expect(screen.getByTestId('search')).toHaveTextContent('?section=sources')
  })
})
