import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '../../i18n'
import { ExportCsvButton } from './ExportCsvButton'

describe('ExportCsvButton', () => {
  it('downloads the export of everything by default', () => {
    render(<ExportCsvButton />)
    const link = screen.getByRole('link', { name: 'Exportar CSV' })
    expect(link).toHaveAttribute('href', '/api/content/export.csv')
    expect(link).toHaveAttribute('download')
  })

  it('downloads the export of one project', () => {
    render(<ExportCsvButton projectId={4} />)
    expect(screen.getByRole('link', { name: 'Exportar CSV' })).toHaveAttribute('href', '/api/content/projects/4/export.csv')
  })
})
