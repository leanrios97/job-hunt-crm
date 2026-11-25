import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../test/fixtures'
import { contentApi, exportCsvUrl } from './api'

afterEach(() => vi.unstubAllGlobals())

function stub(body: unknown = []) {
  const fetchMock = vi.fn(async (..._args: unknown[]) => jsonResponse(body))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const lastCall = (fetchMock: ReturnType<typeof stub>) => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit | undefined]
  return { url, method: init?.method ?? 'GET' }
}

describe('contentApi', () => {
  it('reads the roadmap of a week, or of the current one', async () => {
    const fetchMock = stub({})
    await contentApi.roadmap('2026-11-09')
    expect(lastCall(fetchMock).url).toBe('/api/content/roadmap/?week=2026-11-09')
    await contentApi.roadmap(undefined)
    expect(lastCall(fetchMock).url).toBe('/api/content/roadmap/')
  })

  it('reads the published history and the topic summary of a project', async () => {
    const fetchMock = stub()
    await contentApi.published(4)
    expect(lastCall(fetchMock).url).toBe('/api/content/projects/4/published/')
    await contentApi.topicSummary(4)
    expect(lastCall(fetchMock).url).toBe('/api/content/projects/4/topics/summary/')
  })

  it('converts an idea with a POST', async () => {
    const fetchMock = stub({ id: 9 })
    await contentApi.convertIdea(3)
    expect(lastCall(fetchMock)).toEqual({ url: '/api/content/ideas/3/convert/', method: 'POST' })
  })
})

describe('contentApi.createPublication', () => {
  it('posts the payload to the atomic publications endpoint', async () => {
    const fetchMock = stub({ piece: { id: 1 }, variant: { id: 2 }, metrics: null })
    await contentApi.createPublication({ project: 1 })
    expect(lastCall(fetchMock)).toEqual({ url: '/api/content/publications/', method: 'POST' })
  })
})

describe('exportCsvUrl', () => {
  it('points at the project export or at the export of everything', () => {
    expect(exportCsvUrl()).toBe('/api/content/export.csv')
    expect(exportCsvUrl(4)).toBe('/api/content/projects/4/export.csv')
  })
})
