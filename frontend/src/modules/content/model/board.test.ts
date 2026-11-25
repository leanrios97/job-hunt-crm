import { describe, expect, it } from 'vitest'
import { BOARD_COLUMNS, boardCardId, canDrop, columnOf, dropTargets, groupBoard, moveIntent } from './board'
import type { Roadmap, RoadmapPieceItem, RoadmapVariantItem } from './types'

const piece: RoadmapPieceItem = {
  kind: 'piece',
  id: 11,
  title: 'Reel',
  project: 1,
  project_name: 'P',
  topic: null,
  format: 'reel',
  production_date: null,
  overdue: false,
}

const variant = (status: RoadmapVariantItem['status'], id = 21): RoadmapVariantItem => ({
  kind: 'variant',
  id,
  piece: 12,
  piece_title: 'Post',
  project: 1,
  project_name: 'P',
  platform: 'instagram',
  handle: '@leo',
  status,
  scheduled_at: null,
  published_at: null,
  overdue: false,
})

describe('content board rules', () => {
  it('has the four real states in order', () => {
    expect(BOARD_COLUMNS).toEqual(['produce', 'draft', 'scheduled', 'published'])
  })

  it('places a piece in "to produce" and a variant in the column of its status', () => {
    expect(columnOf(piece)).toBe('produce')
    expect(columnOf(variant('draft'))).toBe('draft')
    expect(columnOf(variant('scheduled'))).toBe('scheduled')
    expect(columnOf(variant('published'))).toBe('published')
  })

  it('lets a piece move only to drafts', () => {
    expect(dropTargets(piece)).toEqual(['draft'])
    expect(canDrop(piece, 'draft')).toBe(true)
    for (const column of ['produce', 'scheduled', 'published'] as const) expect(canDrop(piece, column)).toBe(false)
  })

  it('lets a variant move between draft, scheduled and published in any direction, never to production', () => {
    expect(dropTargets(variant('draft'))).toEqual(['scheduled', 'published'])
    expect(dropTargets(variant('scheduled'))).toEqual(['draft', 'published'])
    expect(dropTargets(variant('published'))).toEqual(['draft', 'scheduled'])
    expect(canDrop(variant('draft'), 'produce')).toBe(false)
    expect(canDrop(variant('draft'), 'draft')).toBe(false)
  })

  it('turns a drop into what has to be saved', () => {
    expect(moveIntent(piece, 'draft')).toEqual({ type: 'produced' })
    expect(moveIntent(variant('scheduled'), 'draft')).toEqual({ type: 'status', status: 'draft' })
    expect(moveIntent(variant('draft'), 'scheduled')).toEqual({ type: 'askDate', status: 'scheduled' })
    expect(moveIntent(variant('draft'), 'published')).toEqual({ type: 'askDate', status: 'published' })
    expect(moveIntent(piece, 'published')).toBeNull()
    expect(moveIntent(variant('draft'), 'produce')).toBeNull()
  })

  it('groups the roadmap per column, applying pending moves (null hides a card)', () => {
    const roadmap: Roadmap = {
      week_start: '2026-11-02',
      week_end: '2026-11-08',
      to_produce: [piece],
      drafts: [variant('draft', 21)],
      scheduled: [variant('scheduled', 22)],
      published: [variant('published', 23)],
    }
    const plain = groupBoard(roadmap, {})
    expect(plain.produce.map(boardCardId)).toEqual(['piece-11'])
    expect(plain.draft.map(boardCardId)).toEqual(['variant-21'])
    expect(plain.scheduled.map(boardCardId)).toEqual(['variant-22'])
    expect(plain.published.map(boardCardId)).toEqual(['variant-23'])

    const moved = groupBoard(roadmap, { 'piece-11': null, 'variant-21': 'published' })
    expect(moved.produce).toEqual([])
    expect(moved.draft).toEqual([])
    expect(moved.published.map(boardCardId)).toEqual(['variant-23', 'variant-21'])
  })
})
