import { describe, expect, it } from 'vitest'
import { MODULES, findModule, isModuleIndex } from './navigation'

const moduleAt = (path: string) => findModule(path)?.id

describe('module navigation config', () => {
  it('lists one module per sidebar entry, settings last', () => {
    expect(MODULES.map((m) => m.id)).toEqual(['home', 'jobSearch', 'network', 'content', 'assistant', 'myCv', 'settings'])
  })

  it('lists the sub-module tabs of each module', () => {
    const tabs = Object.fromEntries(MODULES.map((m) => [m.id, m.tabs.map((t) => t.to)]))
    expect(tabs).toEqual({
      home: ['/', '/metrics'],
      jobSearch: ['/applications', '/prospects', '/opportunities', '/opportunities/dismissals'],
      network: ['/companies', '/contacts'],
      content: ['/content', '/content/projects'],
      assistant: ['/conversations', '/usage'],
      myCv: ['/profile', '/profile/interview', '/cv-variants'],
      settings: ['/settings'],
    })
  })

  it('maps every page, including detail and form pages, to its module', () => {
    expect(moduleAt('/')).toBe('home')
    expect(moduleAt('/metrics')).toBe('home')
    expect(moduleAt('/applications')).toBe('jobSearch')
    expect(moduleAt('/applications/2')).toBe('jobSearch')
    expect(moduleAt('/applications/2/edit')).toBe('jobSearch')
    expect(moduleAt('/prospects/new')).toBe('jobSearch')
    expect(moduleAt('/opportunities/dismissals')).toBe('jobSearch')
    expect(moduleAt('/companies/4')).toBe('network')
    expect(moduleAt('/contacts/9')).toBe('network')
    expect(moduleAt('/conversations')).toBe('assistant')
    expect(moduleAt('/usage')).toBe('assistant')
    expect(moduleAt('/profile')).toBe('myCv')
    expect(moduleAt('/cv-variants/3')).toBe('myCv')
    expect(moduleAt('/profile/interview')).toBe('myCv')
    expect(moduleAt('/profile/interview/a1b2')).toBe('myCv')
    expect(moduleAt('/settings')).toBe('settings')
  })

  it('does not match prefixes that only share the first letters', () => {
    expect(moduleAt('/applicationsx')).toBeUndefined()
    expect(moduleAt('/nope')).toBeUndefined()
  })

  it('marks only the interview tab active inside an interview, not the profile tab', () => {
    const tabs = MODULES.find((m) => m.id === 'myCv')!.tabs
    expect(tabs.find((t) => t.to === '/profile')?.end).toBe(true)
    expect(tabs.find((t) => t.to === '/profile/interview')?.end).toBeFalsy()
  })

  it('treats only the tab routes themselves as module index pages', () => {
    expect(isModuleIndex('/applications')).toBe(true)
    expect(isModuleIndex('/applications/')).toBe(true)
    expect(isModuleIndex('/')).toBe(true)
    expect(isModuleIndex('/applications/2')).toBe(false)
    expect(isModuleIndex('/applications/new')).toBe(false)
    expect(isModuleIndex('/opportunities/dismissals')).toBe(true)
  })

  it('marks only the dismissals tab active on the dismissals page, not the inbox tab', () => {
    const tabs = MODULES.find((m) => m.id === 'jobSearch')!.tabs
    expect(tabs.find((t) => t.to === '/opportunities')?.end).toBe(true)
  })
})
