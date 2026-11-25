import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { RenderedCv } from '../model/types'
import { CvDocument } from './CvDocument'

const baseCv: RenderedCv = {
  variant: { id: 1, name: 'Backend', target_role: 'Backend Engineer', language: 'en' },
  profile: {
    full_name: 'Jane Doe',
    headline: 'Python & AI Engineer',
    email: 'me@example.com',
    phone: '',
    location: 'Remote',
    linkedin_url: '',
    github_url: 'https://github.com/example',
    portfolio_url: '',
    summary: 'Master summary',
  },
  summary: 'Tailored summary',
  experiences: [
    {
      id: 1,
      company: 'Acme',
      role: 'Engineer',
      location: '',
      start_date: '2025-08-01',
      end_date: null,
      description: '',
      highlights: 'Built X\nShipped Y',
      highlight_list: ['Built X', 'Shipped Y'],
      employment_type: 'employee',
      order: 1,
    },
  ],
  education: [],
  skills: [],
  skill_groups: [
    { category: 'Backend', skills: [{ id: 1, name: 'Django', category: 'Backend', level: '', order: 1 }] },
  ],
  projects: [],
}

describe('CvDocument', () => {
  it('renders header, override summary and experience highlights', () => {
    render(<CvDocument cv={baseCv} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Jane Doe' })).toBeInTheDocument()
    expect(screen.getByText('Tailored summary')).toBeInTheDocument()
    expect(screen.queryByText('Master summary')).not.toBeInTheDocument()
    expect(screen.getByText('Shipped Y')).toBeInTheDocument()
    expect(screen.getByText('Aug 2025 – Present')).toBeInTheDocument()
    expect(screen.getByText(/Django/)).toBeInTheDocument()
  })

  it('omits sections without content', () => {
    render(<CvDocument cv={baseCv} />)
    expect(screen.queryByRole('heading', { name: 'Education' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Projects' })).not.toBeInTheDocument()
  })

  it('uses Spanish section titles for Spanish variants', () => {
    render(<CvDocument cv={{ ...baseCv, variant: { ...baseCv.variant, language: 'es' } }} />)
    expect(screen.getByRole('heading', { name: 'Experiencia' })).toBeInTheDocument()
  })
})

describe('CvDocument language', () => {
  it('follows the variant language, not the UI language', async () => {
    const { default: i18n } = await import('../../../shared/i18n')
    await i18n.changeLanguage('es')
    render(<CvDocument cv={baseCv} />)
    expect(screen.getByRole('heading', { name: 'Experience' })).toBeInTheDocument()
    expect(screen.getByText('Aug 2025 – Present')).toBeInTheDocument()
  })

  it('renders Spanish titles for a Spanish variant while the UI is English', () => {
    render(<CvDocument cv={{ ...baseCv, variant: { ...baseCv.variant, language: 'es' } }} />)
    expect(screen.getByRole('heading', { name: 'Experiencia' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Experience' })).not.toBeInTheDocument()
    expect(screen.getByText(/Actualidad/)).toBeInTheDocument()
  })
})

describe('CvDocument safety and labels', () => {
  it('links only http(s) URLs and prints other values as text', () => {
    render(
      <CvDocument
        cv={{
          ...baseCv,
          profile: { ...baseCv.profile, github_url: 'javascript:alert(1)' },
          projects: [{ id: 1, name: 'CRM', description: '', url: 'javascript:alert(2)', tech: '', experience: null, order: 0 }],
        }}
      />,
    )
    for (const link of screen.queryAllByRole('link')) expect(link.getAttribute('href')).toMatch(/^https?:/)
    expect(screen.queryByRole('link', { name: /alert/ })).not.toBeInTheDocument()
  })

  it('names the uncategorized skills group in the CV language', () => {
    const cv = { ...baseCv, variant: { ...baseCv.variant, language: 'es' as const }, skill_groups: [{ category: 'Other', skills: baseCv.skill_groups[0].skills }] }
    render(<CvDocument cv={cv} />)
    expect(screen.getByText('Otros')).toBeInTheDocument()
  })
})
