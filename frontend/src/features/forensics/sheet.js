/** Downloadable reference sheet of a course: what to look at, what it proves, what to avoid. Plain Markdown. */
const cell = text => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ')

/** Headings of the sheet; the interface translates them. */
export const SHEET_TEXT = {
  artifacts: 'Forensic artifacts', name: 'Artifact', where: 'Where it is found', shows: 'What it can show', limits: 'What it cannot prove', examples: 'Examples, step by step', mistake: 'Common mistake',
  commands: 'Commands from the guided lab', references: 'References', origin: 'VoltQuest self-study material. The evidence in the laboratory is synthetic.',
}
const same = text => text

export function referenceSheet(course, { t = same, tc = same, labText = same, title = course.title, origin = '' } = {}) {
  const w = key => t(SHEET_TEXT[key])
  const lines = [`# ${course.code}: ${title}`, '', ...course.objectives.map(text => `- ${tc(text)}`), '', `## ${w('artifacts')}`, '', `| ${['name', 'where', 'shows', 'limits'].map(w).join(' | ')} |`, '| --- | --- | --- | --- |']
  for (const item of course.artifacts) lines.push(`| ${[item.name, item.where, item.shows, item.limits].map(text => cell(tc(text))).join(' | ')} |`)
  lines.push('', `## ${w('examples')}`, '')
  for (const lesson of course.lessons) lines.push(`### ${tc(lesson.title)}`, '', '```text', tc(lesson.example), '```', '', `**${w('mistake')}:** ${tc(lesson.pitfall)}`, '')
  if (course.lab.local?.length) {
    lines.push(`## ${w('commands')}`, '')
    for (const item of course.lab.local) lines.push(`${labText(item.note)}${item.tested ? ` (${item.tested})` : ''}`, '', '```sh', item.run, '```', '')
  }
  lines.push(`## ${w('references')}`, '', ...course.sources.map(source => `- [${source.title}](${source.url})`), '', w('origin'), ...(origin ? [`${origin}/digital-forensics/${course.id}`] : []), '')
  return lines.join('\n')
}
