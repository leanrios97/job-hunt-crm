import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isLanguage } from '../../../shared/i18n'
import { formatMonthRange } from '../../../shared/lib'
import { DetailSkeleton, Drawer, PageHeader, QueryState } from '../../../shared/ui'
import { CvPreview, EMPTY_SELECTION, describeExperience, describeProject, resolveCv } from '../../cv'
import { useReorderProfileSection } from '../hooks'
import { buildFields } from '../model/fields'
import { groupProjectsByExperience } from '../model/projectGroups'
import { education, experiences, projects, skills, useProfile } from '../hooks'
import type { Profile, Project } from '../model/types'
import { BasicsCard } from './BasicsCard'
import { EmploymentBadge } from './EmploymentBadge'
import { EntrySection, type EntryGroup } from './EntrySection'
import { SectionNav } from './SectionNav'
import { SkillsSection } from './SkillsSection'

const SECTION = {
  basics: 'profile-basics',
  experience: 'profile-experience',
  projects: 'profile-projects',
  skills: 'profile-skills',
  education: 'profile-education',
} as const

/** /profile: the master CV, one full-width section per part with a sticky index. */
export function ProfilePage() {
  const { t } = useTranslation()
  const query = useProfile()
  const [previewing, setPreviewing] = useState(false)

  return (
    <QueryState query={query} loading={<DetailSkeleton />}>
      {(profile) => (
        <>
          <PageHeader
            title={t('profile.title')}
            actions={
              <button type="button" className="btn" onClick={() => setPreviewing(true)}>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
                  <path d="M14 3v5h5M9 13h6M9 17h4" />
                </svg>
                {t('profile.preview')}
              </button>
            }
          />
          <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-6">
            <div>
              <SectionNav
                label={t('profile.sectionsNav')}
                sections={[
                  { id: SECTION.basics, label: t('profile.basics') },
                  { id: SECTION.experience, label: t('profile.experience'), count: profile.experiences.length },
                  { id: SECTION.projects, label: t('profile.projects'), count: profile.projects.length },
                  { id: SECTION.skills, label: t('profile.skills'), count: profile.skills.length },
                  { id: SECTION.education, label: t('profile.education'), count: profile.education.length },
                ]}
              />
            </div>
            <ProfileSections profile={profile} />
          </div>
          {previewing && <MasterPreview profile={profile} onClose={() => setPreviewing(false)} />}
        </>
      )}
    </QueryState>
  )
}

function ProfileSections({ profile }: { profile: Profile }) {
  const { t } = useTranslation()
  const fields = useMemo(() => buildFields(t, profile.experiences), [t, profile.experiences])
  const saveExp = experiences.useSave()
  const delExp = experiences.useDelete()
  const saveProj = projects.useSave()
  const delProj = projects.useDelete()
  const saveSkill = skills.useSave()
  const createSkill = skills.useSave()
  const delSkill = skills.useDelete()
  const saveEdu = education.useSave()
  const delEdu = education.useDelete()
  const reorderExp = useReorderProfileSection('experiences')
  const reorderProj = useReorderProfileSection('projects')
  const reorderSkills = useReorderProfileSection('skills')
  const reorderEdu = useReorderProfileSection('education')

  return (
    <div className="mt-4 min-w-0 space-y-5 lg:mt-0">
      <BasicsCard id={SECTION.basics} profile={profile} />
      <EntrySection
        id={SECTION.experience}
        labels={{
          title: t('profile.experience'),
          add: t('profile.addExperience'),
          newTitle: t('profile.newExperience'),
          editTitle: t('profile.editExperience'),
          empty: t('profile.empty.experience'),
        }}
        items={profile.experiences}
        fields={fields.experience}
        save={saveExp}
        onDelete={(id) => delExp.mutateAsync(id)}
        onReorder={(next) => reorderExp.mutate(next)}
        reordering={reorderExp.isPending}
        nameOf={describeExperience}
        meta={(e) => {
          const text = [e.location, e.highlight_list.length > 0 && t('profile.highlightsCount', { count: e.highlight_list.length })].filter(Boolean).join(' · ')
          if (e.employment_type !== 'freelance') return text
          return (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <EmploymentBadge type={e.employment_type} />
              {text}
            </span>
          )
        }}
        aside={(e) => formatMonthRange(e.start_date, e.end_date)}
      />
      <EntrySection
        id={SECTION.projects}
        labels={{
          title: t('profile.projects'),
          add: t('profile.addProject'),
          newTitle: t('profile.newProject'),
          editTitle: t('profile.editProject'),
          empty: t('profile.empty.projects'),
        }}
        items={profile.projects}
        fields={fields.project}
        save={saveProj}
        onDelete={(id) => delProj.mutateAsync(id)}
        onReorder={(next) => reorderProj.mutate(next)}
        reordering={reorderProj.isPending}
        nameOf={describeProject}
        meta={(p) => p.tech}
        groupBy={(items) =>
          groupProjectsByExperience(items, profile.experiences).map<EntryGroup<Project>>(({ experience, items: grouped }) =>
            experience
              ? {
                  key: `experience-${experience.id}`,
                  label: `${experience.company} — ${experience.role}`,
                  heading: (
                    <>
                      <span>{experience.company}</span>
                      <span className="font-normal text-slate-500">{experience.role}</span>
                      <EmploymentBadge type={experience.employment_type} />
                    </>
                  ),
                  items: grouped,
                }
              : { key: 'personal', label: t('profile.personalProjects'), heading: t('profile.personalProjects'), items: grouped },
          )
        }
      />
      <SkillsSection
        id={SECTION.skills}
        skills={profile.skills}
        fields={fields.skill}
        save={saveSkill}
        createSave={createSkill}
        onDelete={(id) => delSkill.mutateAsync(id)}
        onReorder={(next) => reorderSkills.mutate(next)}
        reordering={reorderSkills.isPending}
      />
      <EntrySection
        id={SECTION.education}
        labels={{
          title: t('profile.education'),
          add: t('profile.addEducation'),
          newTitle: t('profile.newEducation'),
          editTitle: t('profile.editEducation'),
          empty: t('profile.empty.education'),
        }}
        items={profile.education}
        fields={fields.education}
        save={saveEdu}
        onDelete={(id) => delEdu.mutateAsync(id)}
        onReorder={(next) => reorderEdu.mutate(next)}
        reordering={reorderEdu.isPending}
        nameOf={(ed) => ed.degree}
        meta={(ed) => ed.institution}
        aside={(ed) => formatMonthRange(ed.start_date, ed.end_date)}
      />
    </div>
  )
}

/** The master CV: every entry, the profile summary, section titles in the UI language. */
function MasterPreview({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const language = isLanguage(i18n.language) ? i18n.language : 'en'
  return (
    <Drawer title={t('profile.previewTitle')} description={t('profile.previewHint')} onClose={onClose} size="wide">
      <CvPreview cv={resolveCv(profile, { ...EMPTY_SELECTION, language })} label={t('cv.previewLabel')} />
    </Drawer>
  )
}
