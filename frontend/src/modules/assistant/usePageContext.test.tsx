import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import i18n from '../../shared/i18n'
import { entityFor, usePageContext } from './usePageContext'

describe('entityFor', () => {
  it.each([
    ['/applications/12', { type: 'application', id: 12 }],
    ['/applications/12/edit', { type: 'application', id: 12 }],
    ['/prospects/3', { type: 'prospect', id: 3 }],
    ['/prospects/3/edit', { type: 'prospect', id: 3 }],
    ['/companies/7', { type: 'company', id: 7 }],
    ['/contacts/9', { type: 'contact', id: 9 }],
    ['/cv-variants/4', { type: 'cv_variant', id: 4 }],
    ['/content/projects/2', { type: 'content_project', id: 2 }],
    ['/content/projects/2/', { type: 'content_project', id: 2 }],
    ['/content/pieces/15', { type: 'content_piece', id: 15 }],
  ])('maps %s', (path, entity) => {
    expect(entityFor(path)).toEqual(entity)
  })

  it.each(['/', '/applications', '/applications/new', '/cv-variants/new', '/settings', '/applications/abc', '/content', '/content/projects', '/content/pieces/abc'])(
    'has no entity on %s',
    (path) => {
      expect(entityFor(path)).toBeNull()
    },
  )
})

describe('usePageContext', () => {
  const wrapper = (path: string) =>
    function Wrapper({ children }: { children: ReactNode }) {
      return <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    }

  it('combines the route, the entity and the UI language', async () => {
    await i18n.changeLanguage('es')
    const { result } = renderHook(() => usePageContext(), { wrapper: wrapper('/companies/7') })
    expect(result.current).toEqual({ route: '/companies/7', entity: { type: 'company', id: 7 }, language: 'es' })
  })

  it('defaults to English for the test locale', () => {
    const { result } = renderHook(() => usePageContext(), { wrapper: wrapper('/') })
    expect(result.current).toEqual({ route: '/', entity: null, language: 'en' })
  })
})
