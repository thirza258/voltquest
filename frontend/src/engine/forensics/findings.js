/** Investigation findings (PRD §10.2): evidence-backed statements, kept apart from evidence and notes. */
import { parseRef } from './refs.js'

export const CLASSIFICATIONS = ['confirmed', 'supported', 'inconclusive', 'contradicted']
export const CONFIDENCE = ['low', 'medium', 'high']
export const CLASSIFICATION_MEANING = {
  confirmed: 'Independent evidence shows it directly.',
  supported: 'The evidence fits and points this way, but another explanation remains possible.',
  inconclusive: 'The available evidence cannot decide it.',
  contradicted: 'The evidence shows it is wrong.',
}

/** Problems that would make a finding indefensible; an empty list means it can be saved as final. */
export function findingProblems(finding) {
  const problems = []
  if (!finding.title?.trim()) problems.push('Give the finding a title')
  if (!(finding.description?.trim().length >= 20)) problems.push('Describe what the evidence shows in at least one sentence')
  if (!CLASSIFICATIONS.includes(finding.classification)) problems.push('Choose a classification')
  if (!CONFIDENCE.includes(finding.confidence)) problems.push('Choose a confidence level')
  const refs = finding.evidenceReferences ?? []
  if (!refs.length) problems.push('Attach at least one evidence reference')
  if (refs.some(ref => !parseRef(ref))) problems.push('A reference is not valid')
  if (!finding.methodology?.trim()) problems.push('Say how you obtained the result, so someone else can repeat it')
  if (['confirmed', 'supported'].includes(finding.classification) && finding.confidence !== 'high' && !(finding.limitations ?? []).some(item => item.trim())) problems.push('State a limitation or an alternative explanation')
  return problems
}
