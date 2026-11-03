import { useSyncExternalStore } from 'react'
import { toast, toastStore, type ToastApi } from './toastStore'

/** Raises toasts from a component (stable reference, safe in effect deps). */
export function useToast(): ToastApi {
  return toast
}

/** The toasts currently on screen. */
export function useToasts() {
  return useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot, toastStore.getSnapshot)
}
