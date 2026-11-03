import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import i18n from '../i18n'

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
})
