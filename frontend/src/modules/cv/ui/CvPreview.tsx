import { useLayoutEffect, useRef, useState } from 'react'
import type { RenderedCv } from '../model/types'
import { CvDocument } from './CvDocument'

/** Width of the A4 `.cv-page` (210mm) in CSS pixels. */
const A4_WIDTH_PX = 794

/**
 * The print layout (CvDocument) scaled down to fit its container, so the preview shows the
 * real page proportions instead of a reflowed approximation.
 */
export function CvPreview({ cv, label }: { cv: RenderedCv; label: string }) {
  const outerRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.6)
  const [height, setHeight] = useState<number>()

  useLayoutEffect(() => {
    const outer = outerRef.current
    const page = pageRef.current
    if (!outer || !page || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const next = Math.min(1, outer.clientWidth / A4_WIDTH_PX) || 0.6
      setScale(next)
      setHeight(page.offsetHeight * next)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(outer)
    observer.observe(page)
    measure()
    return () => observer.disconnect()
  }, [])

  return (
    <section aria-label={label} className="rounded-lg bg-slate-200/70 p-3 ring-1 ring-slate-300/60 ring-inset">
      <div ref={outerRef} className="overflow-hidden">
        <div style={{ height }}>
          <div ref={pageRef} style={{ width: A4_WIDTH_PX, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
            <CvDocument cv={cv} />
          </div>
        </div>
      </div>
    </section>
  )
}
