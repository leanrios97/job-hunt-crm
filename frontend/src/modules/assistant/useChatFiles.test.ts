import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, makeAttachment } from '../../test/fixtures'
import { MAX_PER_MESSAGE } from './model/attachments'
import { useChatFiles } from './useChatFiles'

const pdf = (name = 'cv.pdf') => new File(['%PDF'], name, { type: 'application/pdf' })

let uploads: ((response: Response) => void)[]
let fetchMock: ReturnType<typeof vi.fn>

function deletes() {
  const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
  return calls.filter(([, init]) => init.method === 'DELETE').map(([url]) => url)
}

function finishUpload(index: number, id: number) {
  uploads[index](jsonResponse(makeAttachment({ id, original_name: 'cv.pdf' }), 201))
}

async function added(result: { current: ReturnType<typeof useChatFiles> }, id = 9) {
  act(() => result.current.add([pdf()]))
  await waitFor(() => expect(uploads).toHaveLength(1))
  finishUpload(0, id)
  await waitFor(() => expect(result.current.ready).toEqual([{ id, name: 'cv.pdf' }]))
}

beforeEach(() => {
  uploads = []
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    return new Promise<Response>((resolve) => uploads.push(resolve))
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('useChatFiles', () => {
  it('uploads a file as soon as it is added', async () => {
    const { result } = renderHook(() => useChatFiles())
    await added(result)
    expect(result.current.uploading).toBe(false)
  })

  it('counts files added twice in the same tick', async () => {
    const { result } = renderHook(() => useChatFiles())
    act(() => {
      result.current.add(Array.from({ length: MAX_PER_MESSAGE }, (_, i) => pdf(`${i}.pdf`)))
      result.current.add([pdf('extra.pdf')])
    })
    expect(result.current.files).toHaveLength(MAX_PER_MESSAGE)
    expect(result.current.tooMany).toBe(true)
    await waitFor(() => expect(uploads).toHaveLength(MAX_PER_MESSAGE))
  })

  it('deletes an uploaded file when its chip is removed', async () => {
    const { result } = renderHook(() => useChatFiles())
    await added(result)
    act(() => result.current.remove(result.current.files[0].key))
    expect(result.current.files).toEqual([])
    expect(deletes()).toEqual(['/api/attachments/9/'])
  })

  it('deletes a file whose chip was removed while it uploaded', async () => {
    const { result } = renderHook(() => useChatFiles())
    act(() => result.current.add([pdf()]))
    await waitFor(() => expect(uploads).toHaveLength(1))
    act(() => result.current.remove(result.current.files[0].key))
    expect(deletes()).toEqual([])

    finishUpload(0, 9)
    await waitFor(() => expect(deletes()).toEqual(['/api/attachments/9/']))
    expect(result.current.files).toEqual([])
  })

  it('discard deletes every unsent file', async () => {
    const { result } = renderHook(() => useChatFiles())
    await added(result)
    act(() => result.current.discard())
    expect(result.current.files).toEqual([])
    expect(deletes()).toEqual(['/api/attachments/9/'])
  })

  it('discard also reaches a file still uploading', async () => {
    const { result } = renderHook(() => useChatFiles())
    act(() => result.current.add([pdf()]))
    await waitFor(() => expect(uploads).toHaveLength(1))
    act(() => result.current.discard())
    finishUpload(0, 9)
    await waitFor(() => expect(deletes()).toEqual(['/api/attachments/9/']))
  })

  it('clear forgets the files without deleting them: they were sent', async () => {
    const { result } = renderHook(() => useChatFiles())
    await added(result)
    act(() => result.current.clear())
    expect(result.current.files).toEqual([])
    expect(deletes()).toEqual([])
  })

  it('a failed delete is not an error for the user', async () => {
    fetchMock.mockImplementationOnce(async () => jsonResponse(makeAttachment({ id: 9, original_name: 'cv.pdf' }), 201))
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch')
    })
    const { result } = renderHook(() => useChatFiles())
    act(() => result.current.add([pdf()]))
    await waitFor(() => expect(result.current.ready).toHaveLength(1))
    act(() => result.current.remove(result.current.files[0].key))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(result.current.files).toEqual([])
  })
})
