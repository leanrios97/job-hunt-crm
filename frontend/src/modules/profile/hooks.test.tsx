import { QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../test/fixtures'
import { makeExperience, makeProfile } from '../../test/profileFixtures'
import { createTestQueryClient } from '../../test/render'
import { useReorderProfileSection } from './hooks'
import { PROFILE_KEY } from './keys'
import type { Profile } from './model/types'

const profile = makeProfile({
  experiences: [makeExperience({ id: 1, role: 'A', order: 0 }), makeExperience({ id: 2, role: 'B', order: 1 }), makeExperience({ id: 3, role: 'C', order: 2 })],
})

interface Deferred {
  resolve: (r: Response) => void
}

function setup(serverProfile: Profile = profile) {
  const posts: { url: string; ids: number[]; deferred: Deferred }[] = []
  const gets: string[] = []
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === 'POST') {
      return new Promise<Response>((resolve) => posts.push({ url, ids: JSON.parse(String(init.body)).ids, deferred: { resolve } }))
    }
    gets.push(url)
    return Promise.resolve(jsonResponse(serverProfile))
  })
  vi.stubGlobal('fetch', fetchMock)
  const qc = createTestQueryClient()
  qc.setQueryData(PROFILE_KEY, profile)
  // An observer, so invalidation refetches the profile like a mounted page would.
  new QueryObserver(qc, { queryKey: PROFILE_KEY, queryFn: () => fetch('/api/profile/').then((r) => r.json()), staleTime: Infinity }).subscribe(() => {})
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const { result } = renderHook(() => useReorderProfileSection('experiences'), { wrapper })
  const roles = () => qc.getQueryData<Profile>(PROFILE_KEY)?.experiences.map((e) => e.role)
  return { qc, posts, gets, result, roles }
}

afterEach(() => vi.unstubAllGlobals())

describe('useReorderProfileSection', () => {
  it('saves the whole sequence in one request and shows it at once', async () => {
    const { posts, result, roles } = setup()
    const [a, b, c] = profile.experiences
    act(() => result.current.mutate([b, a, c]))
    await waitFor(() => expect(roles()).toEqual(['B', 'A', 'C']))
    expect(result.current.isPending).toBe(true)
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ url: '/api/profile/experiences/reorder/', ids: [2, 1, 3] })
    posts[0].deferred.resolve(jsonResponse([]))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
  })

  it('runs overlapping reorders one after another and refetches only after the last', async () => {
    const serverAfter = makeProfile({ experiences: [makeExperience({ id: 3, role: 'C', order: 0 }), makeExperience({ id: 1, role: 'A', order: 1 }), makeExperience({ id: 2, role: 'B', order: 2 })] })
    const { posts, gets, result, roles } = setup(serverAfter)
    const [a, b, c] = profile.experiences
    act(() => result.current.mutate([b, a, c]))
    await waitFor(() => expect(posts).toHaveLength(1))
    act(() => result.current.mutate([c, a, b]))

    // The second request waits for the first.
    await new Promise((r) => setTimeout(r, 20))
    expect(posts).toHaveLength(1)
    posts[0].deferred.resolve(jsonResponse([]))
    await waitFor(() => expect(posts).toHaveLength(2))
    expect(posts[1].ids).toEqual([3, 1, 2])
    // No refetch lands between the two reorders.
    expect(gets).toEqual([])
    expect(roles()).toEqual(['C', 'A', 'B'])

    posts[1].deferred.resolve(jsonResponse([]))
    await waitFor(() => expect(gets).toHaveLength(1))
    await waitFor(() => expect(roles()).toEqual(['C', 'A', 'B']))
  })

  it('puts the previous order back when the request fails, then refetches the server state', async () => {
    const { posts, gets, result, roles } = setup()
    const [a, b, c] = profile.experiences
    act(() => result.current.mutate([c, b, a]))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(roles()).toEqual(['C', 'B', 'A'])
    posts[0].deferred.resolve(jsonResponse({ ids: ['Send every entry of this section exactly once.'] }, 400))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(roles()).toEqual(['A', 'B', 'C'])
    await waitFor(() => expect(gets).toEqual(['/api/profile/']))
    expect(roles()).toEqual(['A', 'B', 'C'])
  })
})
