/**
 * The `/search` address and the API request built from it (docs/API.md "Search"). Ranking, matching
 * and visibility are decided on the server (`backend/app/services/search.py`, CONTRACTS §36).
 */

export const TYPES = ['path', 'course', 'topic', 'tutorial', 'level', 'project', 'thread']
export const TYPE_LABELS = { path: 'Learning path', course: 'Course', topic: 'Competency', tutorial: 'Tutorial', level: 'Campaign level', project: 'Community project', thread: 'Discussion' }
export const TYPE_PLURALS = { path: 'Learning paths', course: 'Courses', topic: 'Competencies', tutorial: 'Tutorials', level: 'Campaign levels', project: 'Community projects', thread: 'Discussions' }
export const DIFFICULTIES = ['Fundamental', 'Intermediate', 'Advanced', 'Expert']
export const PAGE_SIZE = 20
/** The API accepts offsets up to 480: with 20 per page, the first 500 results can be paged. */
export const MAX_RESULTS = 500

/** `{ q, types, difficulty, category, sort, page }` from the address, with unknown values dropped. */
export function readSearchParams(params) {
  const page = Number.parseInt(params.get('page') ?? '', 10)
  return {
    q: (params.get('q') ?? '').slice(0, 200),
    types: [...new Set(params.getAll('type').filter(kind => TYPES.includes(kind)))],
    difficulty: DIFFICULTIES.includes(params.get('difficulty')) ? params.get('difficulty') : '',
    category: (params.get('category') ?? '').slice(0, 80),
    sort: params.get('sort') === 'recent' ? 'recent' : 'relevance',
    page: Math.min(Number.isFinite(page) && page > 0 ? page : 1, MAX_RESULTS / PAGE_SIZE),
  }
}

export function searchRequest(state) {
  return { q: state.q.trim(), type: state.types, difficulty: state.difficulty, category: state.category, sort: state.sort,
    limit: PAGE_SIZE, offset: (state.page - 1) * PAGE_SIZE }
}

/** Pages a learner can open: every result, up to the API's paging window. */
export function pageCount(total) {
  return Math.ceil(Math.min(total, MAX_RESULTS) / PAGE_SIZE)
}
