import { choicesResult, numberResult, pairwiseResult, ratingResult, relationResult, textareaResult } from '../../engine/labeling/results.js'

/**
 * The studio's working annotation ("draft") is exactly the Label Studio `result` list that Submit
 * stores, so the Result JSON panel always shows what would be saved. These helpers return new lists.
 */
export const LEARNER = 1

export function learnerAnnotation(task) {
  return [...(task?.annotations ?? [])].reverse().find(annotation => annotation.completed_by === LEARNER && !annotation.ground_truth) ?? null
}
/** Prefilled like Label Studio: the learner's annotation, else the newest prediction when prelabeling is on. */
export function initialDraft(task, usePredictions = false) {
  const own = learnerAnnotation(task)
  if (own) return structuredClone(own.was_cancelled ? [] : own.result)
  if (usePredictions && task?.predictions?.length) return structuredClone(task.predictions.at(-1).result)
  return []
}

export function setChoice(draft, { control, object, value, multiple, id }) {
  const existing = draft.find(item => item.from_name === control && item.type === 'choices')
  const current = existing?.value.choices ?? []
  const next = multiple ? (current.includes(value) ? current.filter(item => item !== value) : [...current, value]) : (current.includes(value) && current.length === 1 ? [] : [value])
  const rest = draft.filter(item => item !== existing)
  return next.length ? [...rest, choicesResult({ id: existing?.id ?? id, control, object, choices: next })] : rest
}
function replaceSingle(draft, control, result) {
  const rest = draft.filter(item => item.from_name !== control)
  return result ? [...rest, result] : rest
}
export const setRating = (draft, { control, object, rating, id }) => replaceSingle(draft, control, rating ? ratingResult({ id: draft.find(item => item.from_name === control)?.id ?? id, control, object, rating }) : null)
export const setNumber = (draft, { control, object, number, id }) => replaceSingle(draft, control, Number.isFinite(number) ? numberResult({ id: draft.find(item => item.from_name === control)?.id ?? id, control, object, number }) : null)
export const setPairwise = (draft, { control, selected, id }) => {
  const current = draft.find(item => item.from_name === control)?.value.selected
  return replaceSingle(draft, control, current === selected ? null : pairwiseResult({ id: draft.find(item => item.from_name === control)?.id ?? id, control, selected }))
}
export function setTextarea(draft, { control, object, text, id }) {
  return replaceSingle(draft, control, text.length ? textareaResult({ id: draft.find(item => item.from_name === control)?.id ?? id, control, object, text }) : null)
}
export function addRegion(draft, result) { return [...draft, result] }
/** Removing a region also removes relations that point at it, as the editor does. */
export function removeRegion(draft, id) {
  return draft.filter(item => item.id !== id && !(item.type === 'relation' && (item.from_id === id || item.to_id === id)))
}
export function addRelation(draft, { from, to, label }) {
  if (!from || !to || from === to || draft.some(item => item.type === 'relation' && item.from_id === from && item.to_id === to)) return draft
  return [...draft, relationResult({ from, to, labels: label ? [label] : [] })]
}
export const regionsOf = draft => draft.filter(item => item.type !== 'relation' && ['labels', 'rectanglelabels', 'polygonlabels', 'keypointlabels', 'timeserieslabels'].includes(item.type))
