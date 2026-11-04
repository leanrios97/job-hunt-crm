declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** The stale threshold: it drives `is_stale` wherever applications are shown. */
    'settings:staleDays': true
  }
}

export const appSettingsKey = ['app-settings'] as const
