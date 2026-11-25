import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../../../shared/api'
import { TextAreaField } from '../../../shared/ui'
import { addKeywords } from '../model/describe'
import { analyzePostQueries, MAX_BOOLEAN_OPERATORS, type PostQueryLimits } from '../model/postQueries'
import type { PostQueriesState } from '../model/types'
import { ChipsInput } from './ChipsInput'
import type { FormSectionProps } from './ParameterSection'

/** The backend's message for `post_queries`: one list, or one list per rejected phrase. */
function postQueriesError(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || !error.body || typeof error.body !== 'object') return undefined
  const value = (error.body as Record<string, unknown>).post_queries
  if (value === undefined) return undefined
  const messages = Array.isArray(value) ? value : typeof value === 'object' && value ? Object.values(value).flat() : [value]
  return messages.map(String).join(' ')
}

interface Props extends FormSectionProps {
  /** The error of the last Save, for the fields that show the API's own message. */
  saveError: unknown
  /** The keywords text typed and not added yet. */
  typed: string
  onTyped: (text: string) => void
  showPending: boolean
  /** The queries that will be sent, when the effective block loaded. */
  queries?: PostQueriesState
  limits: PostQueryLimits
}

/** "What I search": the keywords, the LinkedIn post phrases, the queries in force and the daily switch. */
export function SearchSection({ form, patch, errors, saveError, typed, onTyped, showPending, queries, limits }: Props) {
  const { t } = useTranslation()
  const posts = analyzePostQueries(form.postText, limits)
  const postProblems = [
    posts.tooMany && t('opportunities.prefs.postQueriesTooMany', { max: limits.maxQueries }),
    ...posts.tooLong.map((line) => t('opportunities.prefs.postQueriesTooLong', { line, max: limits.maxChars })),
  ].filter(Boolean)

  return (
    <>
      <ChipsInput
        label={t('opportunities.prefs.keywords')}
        hint={t('opportunities.prefs.keywordsHint')}
        addLabel={t('opportunities.prefs.addKeyword')}
        placeholder={t('opportunities.prefs.keywordsPlaceholder')}
        value={form.keywords}
        onChange={(keywords) => patch({ keywords })}
        typed={typed}
        onTypedChange={onTyped}
        add={(current, text) => ({ list: addKeywords(current, text), error: null })}
        problemText={() => ''}
        removeLabel={(keyword) => t('opportunities.prefs.removeKeyword', { keyword })}
        commitKeys={['Enter', ',']}
        showPending={showPending}
        error={errors.keywords}
      />

      <div>
        <TextAreaField
          label={t('opportunities.prefs.postQueries')}
          hint={t('opportunities.prefs.postQueriesHint')}
          error={postProblems.join(' ') || postQueriesError(saveError)}
          rows={4}
          value={form.postText}
          onChange={(e) => patch({ postText: e.target.value })}
          placeholder={t('opportunities.prefs.postQueriesPlaceholder')}
        />
        <p className="mt-1 text-xs text-slate-500">{t('opportunities.prefs.postQueriesCount', { count: posts.queries.length, max: limits.maxQueries })}</p>
        {posts.manyOperators.map((line) => (
          <p key={line} role="status" className="mt-1 text-xs text-amber-800">
            {t('opportunities.prefs.postQueriesOperators', { line, max: MAX_BOOLEAN_OPERATORS })}
          </p>
        ))}
      </div>

      {queries && <EffectiveQueries queries={queries} />}

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={form.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
        <span>
          <span className="font-medium text-slate-800">{t('opportunities.prefs.enabled')}</span>
          <span className="block text-xs text-slate-500">{t('opportunities.prefs.enabledHint')}</span>
        </span>
      </label>
    </>
  )
}

function EffectiveQueries({ queries }: { queries: PostQueriesState }) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="rounded-md bg-slate-50 p-3">
      <h4 id={id} className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
        {t('opportunities.params.queries.title')}
      </h4>
      {queries.effective.length > 0 ? (
        <>
          <p className="mt-1 text-xs text-slate-600">{queries.derived ? t('opportunities.params.queries.derived') : t('opportunities.params.queries.saved')}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-800">
            {queries.effective.map((query) => (
              <li key={query}>{query}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-1 text-sm text-slate-700">{t('opportunities.params.queries.none')}</p>
      )}
      {queries.skipped_invalid.length > 0 && (
        <div className="mt-2 text-xs text-amber-900">
          <p>{t('opportunities.params.queries.skipped')}</p>
          <ul className="list-disc pl-5">
            {queries.skipped_invalid.map((query, index) => (
              <li key={`${index}-${String(query)}`}>{typeof query === 'string' ? query : JSON.stringify(query)}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500">{t('opportunities.params.queries.unsavedNote')}</p>
    </div>
  )
}
