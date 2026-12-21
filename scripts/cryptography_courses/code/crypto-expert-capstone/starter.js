// Guided mode: list what an experiment record is missing before anyone can reproduce it.
// The command and seed checks are done; add the versions, parameters and results checks.
function reproducibilityReport(run) {
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  const nonEmptyObject = value => isObject(value) && Object.keys(value).length > 0
  const nonEmptyString = value => typeof value === 'string' && value.trim().length > 0
  if (!isObject(run)) return null

  const problems = []
  if (!nonEmptyString(run.command)) problems.push('command')
  if (!Number.isSafeInteger(run.seed) || run.seed < 0) problems.push('seed')

  // TODO 1: 'versions' when run.versions is not a non-empty object; otherwise 'version:<name>' for each
  //         version that is not pinned, i.e. does not match /^\d+(\.\d+)+$/ ("latest", ">=50", "3.x").
  // TODO 2: 'parameters' when run.parameters is not a non-empty object.
  // TODO 3: 'results' when run.results is not a non-empty array; otherwise 'result:<index>' for each
  //         result without a non-empty metric and unit, or with fewer than 5 finite numbers in values.

  return problems.sort()
}
