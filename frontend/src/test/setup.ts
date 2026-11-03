import '@testing-library/jest-dom/vitest'
import { act, cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { toastStore } from '../shared/feedback/toastStore'
import i18n from '../shared/i18n'

// Tests run in English by default so assertions stay deterministic; tests that
// exercise Spanish switch explicitly.
beforeEach(async () => {
  await i18n.changeLanguage('en')
  try {
    localStorage.clear()
  } catch {
    // Storage may be unavailable; nothing to reset.
  }
})

afterEach(() => {
  cleanup()
  // Toasts live in a module-level store: never leak them (or their timers) across tests.
  act(() => toastStore.clear())
})
