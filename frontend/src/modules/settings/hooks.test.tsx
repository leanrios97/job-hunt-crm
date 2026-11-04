import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dependsOn } from '../../shared/api'
import { jsonResponse } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import { useSaveAppSettings } from './hooks'
import { appSettingsKey } from './keys'

afterEach(() => vi.unstubAllGlobals())

dependsOn('settings:staleDays', [['probe-stale']])

describe('useSaveAppSettings', () => {
  it('stores the saved settings and publishes only settings:staleDays', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ stale_after_days: 7 })))
    const qc = createTestQueryClient()
    for (const key of [['probe-stale'], ['unrelated']]) qc.setQueryData(key, {})
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useSaveAppSettings(), { wrapper })
    await act(() => result.current.mutateAsync({ stale_after_days: 7 }))
    expect(qc.getQueryData(appSettingsKey)).toEqual({ stale_after_days: 7 })
    expect(qc.getQueryState(['probe-stale'])?.isInvalidated).toBe(true)
    expect(qc.getQueryState(['unrelated'])?.isInvalidated).toBe(false)
  })
})
