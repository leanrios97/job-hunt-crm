import { dependsOn } from '../../shared/api'

declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** The order of a profile section changed: rendered CVs follow it. */
    'profile:reordered': true
  }
}

/** The profile read (basics plus every section). */
export const PROFILE_KEY = ['profile'] as const

/** Every reorder mutation, across sections; refreshes wait until none is running. */
export const REORDER_KEY = ['profile', 'reorder'] as const

export type ProfileSection = 'experiences' | 'education' | 'skills' | 'projects'

// An applied interview proposal changes the profile.
dependsOn('interview:applied', [PROFILE_KEY])
