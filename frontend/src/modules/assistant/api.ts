import { http, type Id } from '../../shared/api'
import type { Attachment } from '../applications'

/**
 * A file sent in an assistant chat: stored without an application, so it only belongs to
 * the conversation. (An application's own files go through modules/applications.)
 */
export function uploadAttachment(file: File) {
  const form = new FormData()
  form.append('file', file)
  return http.upload<Attachment>('/attachments/', form)
}

export function deleteAttachment(id: Id) {
  return http.delete(`/attachments/${id}/`)
}
