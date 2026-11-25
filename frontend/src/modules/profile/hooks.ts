import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateFor, resource } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import { fetchProfile, reorderSection, saveProfileBasics } from './api'
import { PROFILE_KEY, REORDER_KEY, type ProfileSection } from './keys'
import type { Education, Experience, Profile, ProfileBasics, Project, Skill } from './model/types'

/** Toasts for an entry's save (inline field errors stay in the form) and delete. */
const ENTRY_FEEDBACK = {
  meta: {
    save: mutationMeta('toasts.entrySaved', { inlineFieldErrors: true }),
    delete: mutationMeta('toasts.entryDeleted'),
  },
}

export const experiences = resource<Experience>('/profile/experiences', 'experiences', ENTRY_FEEDBACK)
export const education = resource<Education>('/profile/education', 'education', ENTRY_FEEDBACK)
export const skills = resource<Skill>('/profile/skills', 'skills', ENTRY_FEEDBACK)
export const projects = resource<Project>('/profile/projects', 'projects', ENTRY_FEEDBACK)

export function useProfile() {
  return useQuery({ queryKey: PROFILE_KEY, queryFn: fetchProfile })
}

export function useSaveProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: ProfileBasics) => saveProfileBasics(data),
    onSuccess: (profile) => qc.setQueryData(PROFILE_KEY, profile),
    meta: { successMessage: 'toasts.profileSaved', inlineFieldErrors: true },
  })
}

/**
 * Persists a new sequence of one profile section with one request. The list shows the new
 * sequence at once and a failure puts the previous one back. Reorders of a section run one
 * after another (mutation scope), and the profile is refetched only once no reorder is
 * left, so a refetch never lands between two moves and undoes the second one on screen.
 */
export function useReorderProfileSection<K extends ProfileSection>(section: K) {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: [...REORDER_KEY, section],
    scope: { id: `profile-reorder-${section}` },
    mutationFn: (items: Profile[K]) => reorderSection(section, items.map((item) => item.id)),
    onMutate: async (items) => {
      await qc.cancelQueries({ queryKey: PROFILE_KEY })
      const previous = qc.getQueryData<Profile>(PROFILE_KEY)
      if (previous) qc.setQueryData<Profile>(PROFILE_KEY, { ...previous, [section]: items.map((item, order) => ({ ...item, order })) })
      return { previous }
    },
    onError: (_error, _items, context) => {
      if (context?.previous) qc.setQueryData(PROFILE_KEY, context.previous)
    },
    onSettled: () => {
      // This mutation still counts as running here.
      if (qc.isMutating({ mutationKey: REORDER_KEY }) > 1) return
      return Promise.all([qc.invalidateQueries({ queryKey: PROFILE_KEY }), invalidateFor(qc, 'profile:reordered')])
    },
    meta: mutationMeta(undefined, { errorMessage: 'toasts.reorderFailed' }),
  })
}
