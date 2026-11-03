import { useCallback, useMemo, useRef, useState } from 'react'
import { deleteAttachment, uploadAttachment } from '../../api/hooks'
import { MAX_PER_MESSAGE, fileProblem, type FileProblem } from './attachments'
import type { ChatAttachment } from './useAssistantChat'

export interface ChatFile {
  key: string
  name: string
  attachment?: ChatAttachment
  problem?: FileProblem
}

// A file left behind only wastes disk space: not worth interrupting the user.
const dropFromServer = (attachment: ChatAttachment) => void deleteAttachment(attachment.id).catch(() => undefined)

/**
 * The files of the message being written. Each one uploads as soon as it is added, so a
 * file that ends up not being sent must be deleted again: remove() and discard() do that,
 * clear() is for files that were sent.
 */
export function useChatFiles() {
  const [files, setFiles] = useState<ChatFile[]>([])
  const [tooMany, setTooMany] = useState(false)
  // Always the latest list: two adds in one tick must count each other, and uploading
  // has to happen outside a state updater, which may run twice.
  const latest = useRef(files)

  const commit = useCallback((next: ChatFile[]) => {
    latest.current = next
    setFiles(next)
  }, [])

  const update = useCallback(
    (key: string, patch: Partial<ChatFile>) => commit(latest.current.map((f) => (f.key === key ? { ...f, ...patch } : f))),
    [commit],
  )

  const add = useCallback(
    (picked: File[]) => {
      const free = Math.max(MAX_PER_MESSAGE - latest.current.filter((f) => !f.problem).length, 0)
      setTooMany(picked.length > free)
      const added = picked.slice(0, free).map((file) => ({ file, key: crypto.randomUUID(), problem: fileProblem(file) }))
      commit([...latest.current, ...added.map(({ file, key, problem }) => ({ key, name: file.name, problem: problem ?? undefined }))])
      for (const { file, key, problem } of added) {
        if (problem) continue
        uploadAttachment(file).then(
          (uploaded) => {
            const attachment = { id: uploaded.id, name: uploaded.original_name }
            // Gone from the list while it uploaded: nothing will ever send it.
            if (latest.current.some((f) => f.key === key)) update(key, { attachment })
            else dropFromServer(attachment)
          },
          () => update(key, { problem: { code: 'upload' } }),
        )
      }
    },
    [commit, update],
  )

  const remove = useCallback(
    (key: string) => {
      const attachment = latest.current.find((f) => f.key === key)?.attachment
      if (attachment) dropFromServer(attachment)
      commit(latest.current.filter((f) => f.key !== key))
      setTooMany(false)
    },
    [commit],
  )

  const clear = useCallback(() => {
    commit([])
    setTooMany(false)
  }, [commit])

  const discard = useCallback(() => {
    latest.current.forEach((f) => f.attachment && dropFromServer(f.attachment))
    clear()
  }, [clear])

  const ready = useMemo(() => files.flatMap((f) => (f.attachment ? [f.attachment] : [])), [files])
  const uploading = files.some((f) => !f.attachment && !f.problem)

  return { files, tooMany, ready, uploading, add, remove, clear, discard }
}
