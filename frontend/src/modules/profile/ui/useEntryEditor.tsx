import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../../../shared/ui'
import type { SaveMutation } from '../model/fields'
import type { Id } from '../../../shared/api'

interface EntryEditorOptions<T> {
  /** The section's current entries: a deleted one moves the focus to the heading once it is gone. */
  items: readonly { id: Id }[]
  save: SaveMutation
  /** Resolves once deleted (and the profile refetched); the confirmation stays pending until then. */
  onDelete: (id: Id) => Promise<unknown>
  nameOf: (item: T) => string
}

/**
 * State shared by the profile sections: which entry the drawer edits ('new' to create one),
 * the in-app delete confirmation, and where the focus goes when the entry it came from is
 * gone (the section heading).
 */
export function useEntryEditor<T extends { id: Id }>({ items, save, onDelete, nameOf }: EntryEditorOptions<T>) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<T | 'new' | null>(null)
  const { confirm, confirmDialog } = useConfirm()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const deletedRef = useRef<Id | null>(null)
  const itemsRef = useRef(items)

  // The row (or chip) the focus would go back to disappears with the refetch after a
  // delete, which can land after the dialogs closed: move the focus once it is gone.
  useEffect(() => {
    itemsRef.current = items
    if (deletedRef.current === null || items.some((item) => item.id === deletedRef.current)) return
    deletedRef.current = null
    headingRef.current?.focus()
  }, [items])

  const open = (target: T | 'new') => {
    // A drawer starts clean even if the shared mutation failed for another entry before.
    save.reset()
    setEditing(target)
  }
  const close = () => setEditing(null)
  const askDelete = (item: T) =>
    void confirm({
      title: t('profile.deleteEntryConfirm'),
      message: t('profile.deleteEntryMessage', { name: nameOf(item) }),
      confirmLabel: t('confirm.delete'),
      destructive: true,
      onConfirm: async () => {
        await onDelete(item.id)
        // Still listed: the refetch has not landed yet, so wait for it (see the effect above).
        if (itemsRef.current.some((entry) => entry.id === item.id)) deletedRef.current = item.id
        setEditing(null)
      },
    })

  return { editing, open, close, askDelete, confirmDialog, headingRef, returnFocus: () => headingRef.current }
}
