import i18n, { isLanguage } from '../../../shared/i18n'
import { formatMonthRange, safeHref } from '../../../shared/lib'
import { OTHER_CATEGORY } from '../model/resolveCv'
import type { RenderedCv } from '../model/types'

/** A stored URL as a link only when it is a safe http(s) URL; otherwise plain text. */
function ExternalLink({ url, strip }: { url: string; strip: RegExp }) {
  const href = safeHref(url)
  const text = url.replace(strip, '')
  return href ? <a href={href}>{text}</a> : <span>{text}</span>
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="cv-section">
      <h2 className="cv-section-title">{title}</h2>
      {children}
    </section>
  )
}

/**
 * Print-ready A4 CV layout. Pure presentation: receives the resolved CV from the API.
 * Section titles and dates follow the variant's own language (the CV targets an offer),
 * never the UI language.
 */
export function CvDocument({ cv }: { cv: RenderedCv }) {
  const lng = isLanguage(cv.variant.language) ? cv.variant.language : 'en'
  const t = i18n.getFixedT(lng, 'translation', 'cv.document')
  const p = cv.profile
  const links = [p.email, p.phone, p.location, p.linkedin_url, p.github_url, p.portfolio_url].filter(Boolean)

  return (
    <article className="cv-page" lang={lng}>
      <header className="cv-header">
        <h1 className="cv-name">{p.full_name}</h1>
        {p.headline && <p className="cv-headline">{p.headline}</p>}
        {links.length > 0 && (
          <p className="cv-contact">
            {links.map((l, i) => (
              <span key={l}>
                {i > 0 && <span aria-hidden="true"> · </span>}
                {/^[a-z][a-z0-9+.-]*:/i.test(l) ? <ExternalLink url={l} strip={/^https?:\/\/(www\.)?/} /> : l}
              </span>
            ))}
          </p>
        )}
      </header>

      {cv.summary && (
        <Section title={t('summary')}>
          <p className="cv-text">{cv.summary}</p>
        </Section>
      )}

      {cv.experiences.length > 0 && (
        <Section title={t('experience')}>
          {cv.experiences.map((e) => (
            <div key={e.id} className="cv-entry">
              <div className="cv-entry-head">
                <span>
                  <strong>{e.role}</strong> — {e.company}
                  {e.location && `, ${e.location}`}
                </span>
                <span className="cv-dates">{formatMonthRange(e.start_date, e.end_date, lng)}</span>
              </div>
              {e.description && <p className="cv-text">{e.description}</p>}
              {e.highlight_list.length > 0 && (
                <ul className="cv-list">
                  {e.highlight_list.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </Section>
      )}

      {cv.projects.length > 0 && (
        <Section title={t('projects')}>
          {cv.projects.map((pr) => (
            <div key={pr.id} className="cv-entry">
              <div className="cv-entry-head">
                <strong>{pr.name}</strong>
                {pr.url && <ExternalLink url={pr.url} strip={/^https?:\/\//} />}
              </div>
              {pr.description && <p className="cv-text">{pr.description}</p>}
              {pr.tech && <p className="cv-tech">{pr.tech}</p>}
            </div>
          ))}
        </Section>
      )}

      {cv.skill_groups.length > 0 && (
        <Section title={t('skills')}>
          <dl className="cv-skills">
            {cv.skill_groups.map((g) => (
              <div key={g.category}>
                <dt>{g.category === OTHER_CATEGORY ? t('other') : g.category}</dt>
                <dd>{g.skills.map((s) => (s.level ? `${s.name} (${s.level})` : s.name)).join(', ')}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      {cv.education.length > 0 && (
        <Section title={t('education')}>
          {cv.education.map((ed) => (
            <div key={ed.id} className="cv-entry-head">
              <span>
                <strong>{ed.degree}</strong> — {ed.institution}
              </span>
              <span className="cv-dates">{formatMonthRange(ed.start_date, ed.end_date, lng)}</span>
            </div>
          ))}
        </Section>
      )}
    </article>
  )
}
