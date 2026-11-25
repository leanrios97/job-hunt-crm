import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AssistantMarkdown } from './AssistantMarkdown'

describe('AssistantMarkdown', () => {
  it('never loads an image: the URL could carry data out', () => {
    const { container } = render(<AssistantMarkdown text="Look ![the chart](https://evil.example/p?d=secret)" />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.innerHTML).not.toContain('evil.example')
    expect(screen.getByText('the chart', { exact: false })).toBeInTheDocument()
  })

  it('drops an image without alt text', () => {
    const { container } = render(<AssistantMarkdown text="![](https://evil.example/p)" />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.innerHTML).not.toContain('evil.example')
  })

  it('still renders links', () => {
    render(<AssistantMarkdown text="[site](https://example.com)" />)
    expect(screen.getByRole('link', { name: 'site' })).toHaveAttribute('href', 'https://example.com')
  })
})
