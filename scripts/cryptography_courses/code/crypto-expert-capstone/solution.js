// Reference solution: list what an experiment record is missing before anyone can reproduce it.
function reproducibilityReport(run) {
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  const nonEmptyObject = value => isObject(value) && Object.keys(value).length > 0
  const nonEmptyString = value => typeof value === 'string' && value.trim().length > 0
  if (!isObject(run)) return null

  const problems = []
  if (!nonEmptyString(run.command)) problems.push('command')
  if (!Number.isSafeInteger(run.seed) || run.seed < 0) problems.push('seed')
  if (!nonEmptyObject(run.versions)) problems.push('versions')
  else {
    for (const [name, version] of Object.entries(run.versions)) {
      // pinned = digits separated by dots, at least major.minor ("3.14.4", "50.0.1")
      if (typeof version !== 'string' || !/^\d+(\.\d+)+$/.test(version)) problems.push(`version:${name}`)
    }
  }
  if (!nonEmptyObject(run.parameters)) problems.push('parameters')
  if (!Array.isArray(run.results) || run.results.length === 0) problems.push('results')
  else {
    run.results.forEach((result, index) => {
      const complete = isObject(result) && nonEmptyString(result.metric) && nonEmptyString(result.unit) &&
        Array.isArray(result.values) && result.values.length >= 5 &&
        result.values.every(value => typeof value === 'number' && Number.isFinite(value))
      if (!complete) problems.push(`result:${index}`)
    })
  }
  return problems.sort()
}
