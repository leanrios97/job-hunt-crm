import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { nextOrder, sortByOrder } from '../../../shared/lib'
import { Empty } from '../../../shared/ui'
import { OTHER_CATEGORY, describeSkill, groupSkills } from '../../cv'
import type { FieldDef, SaveMutation } from '../model/fields'
import { reorderSkillsInCategory, replaceSkillGroup } from '../model/skillOrder'
import type { Id } from '../../../shared/api'
import type { Skill } from '../model/types'
import { EntryDrawer } from './EntryDrawer'
import { QuickAddSkill } from './QuickAddSkill'
import { SectionCard } from './SectionCard'
import { SortableList } from './SortableList'
import { useEntryEditor } from './useEntryEditor'

interface SkillsSectionProps {
  id: string
  skills: Skill[]
  fields: FieldDef[]
  save: SaveMutation
  /** A separate mutation for the quick-add row, so its errors stay next to it. */
  createSave: SaveMutation
  onDelete: (id: Id) => Promise<unknown>
  onReorder: (next: Skill[]) => void
  reordering?: boolean
}

/**
 * Skills as chips grouped by category (the way the CV prints them). A quick-add row creates
 * one with Enter; a chip opens it in a drawer to edit, move within its category or delete.
 */
export function SkillsSection({ id, skills, fields, save, createSave, onDelete, onReorder, reordering }: SkillsSectionProps) {
  const { t } = useTranslation()
  const editor = useEntryEditor<Skill>({ items: skills, save, onDelete, nameOf: describeSkill })
  const { editing } = editor
  const ordered = sortByOrder(skills)
  const groups = groupSkills(ordered)
  const categories = [...new Set(skills.map((s) => s.category).filter(Boolean))]
  const categoryLabel = (category: string) => (category === OTHER_CATEGORY ? t('profile.uncategorized') : category)

  // The edited skill's live position, so Move earlier/later reflect each move.
  const current = editing && editing !== 'new' ? ordered.find((s) => s.id === editing.id) : undefined
  const currentGroup = current ? groups.find((g) => g.skills.some((s) => s.id === current.id)) : undefined
  const position = currentGroup && current ? currentGroup.skills.findIndex((s) => s.id === current.id) : -1
  const moveCurrent = (to: number) => currentGroup && onReorder(reorderSkillsInCategory(ordered, currentGroup.category, position, to))

  return (
    <SectionCard id={id} title={t('profile.skills')} count={skills.length} saving={reordering} headingRef={editor.headingRef}>
      <div className="space-y-5 p-4">
        <QuickAddSkill categories={categories} save={createSave} order={nextOrder(skills)} />
        {groups.length === 0 ? (
          <Empty>{t('profile.empty.skills')}</Empty>
        ) : (
          <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
            {groups.map((group) => (
              <SkillGroup
                key={group.category}
                label={categoryLabel(group.category)}
                scope={group.category}
                skills={group.skills}
                onOpen={editor.open}
                onReorder={(next) => onReorder(replaceSkillGroup(ordered, group.category, next))}
              />
            ))}
          </div>
        )}
        {skills.length > 1 && <p className="text-xs text-slate-500">{t('profile.skillsReorderHint')}</p>}
      </div>
      {editing && editing !== 'new' && (
        <EntryDrawer
          key={editing.id}
          title={t('profile.editSkill')}
          fields={fields}
          save={save}
          item={editing}
          suggestions={{ category: categories }}
          onClose={editor.close}
          onDelete={() => editor.askDelete(editing)}
          returnFocus={editor.returnFocus}
          footerExtra={
            currentGroup &&
            currentGroup.skills.length > 1 && (
              <span className="flex gap-1">
                <button type="button" className="btn" disabled={position <= 0} onClick={() => moveCurrent(position - 1)}>
                  {t('profile.moveEarlier')}
                </button>
                <button type="button" className="btn" disabled={position >= currentGroup.skills.length - 1} onClick={() => moveCurrent(position + 1)}>
                  {t('profile.moveLater')}
                </button>
              </span>
            )
          }
        />
      )}
      {editor.confirmDialog}
    </SectionCard>
  )
}

interface SkillGroupProps {
  label: string
  scope: string
  skills: Skill[]
  onOpen: (s: Skill) => void
  onReorder: (next: Skill[]) => void
}

function SkillGroup({ label, scope, skills, onOpen, onReorder }: SkillGroupProps) {
  const { t } = useTranslation()
  const headingId = useId()
  return (
    <div role="group" aria-labelledby={headingId}>
      <h3 className="mb-1.5 flex items-baseline gap-1.5 text-xs font-semibold text-slate-700">
        <span id={headingId}>{label}</span>
        <span className="font-normal text-slate-400 tabular-nums">{skills.length}</span>
      </h3>
      <SortableList
        items={skills}
        onReorder={onReorder}
        scope={`skills-${scope}`}
        className="flex flex-wrap gap-1.5"
        renderItem={(skill, { handle }) => {
          const { ref, ...listeners } = handle
          return (
            <button
              ref={ref}
              {...listeners}
              type="button"
              onClick={() => onOpen(skill)}
              aria-label={t('profile.editItem', { name: describeSkill(skill) })}
              className="inline-flex min-h-7 cursor-pointer touch-manipulation items-center gap-1 rounded-full border border-slate-300 bg-white px-3 text-sm text-slate-800 hover:border-sky-600 hover:bg-sky-50 hover:text-sky-900"
            >
              {skill.name}
              {skill.level && <span className="text-xs text-slate-500">· {skill.level}</span>}
            </button>
          )
        }}
      />
    </div>
  )
}
