import { useTranslation } from 'react-i18next'
import { useConfirm } from '../../../shared/ui'

/**
 * Closing a form with unsaved edits (Escape, backdrop, close or cancel) asks first.
 * Render `confirmDialog` inside the form's drawer.
 */
export function useDiscardGuard(dirty: boolean, onClose: () => void) {
  const { t } = useTranslation()
  const { confirm, confirmDialog } = useConfirm()
  const requestClose = () => {
    if (!dirty) return onClose()
    void confirm({
      title: t('profile.discard.title'),
      message: t('profile.discard.message'),
      confirmLabel: t('profile.discard.confirm'),
      cancelLabel: t('profile.discard.keep'),
      destructive: true,
      onConfirm: onClose,
    })
  }
  return { requestClose, confirmDialog }
}
