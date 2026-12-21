// Guided mode: Welch's t statistic for two samples of timing measurements.
// t = (mean(a) − mean(b)) / sqrt(var(a)/na + var(b)/nb), rounded to 3 decimals; null for invalid input.
function welchT(a, b) {
  const valid = sample => Array.isArray(sample) && sample.length >= 2 && sample.every(Number.isFinite)
  if (!valid(a) || !valid(b)) return null
  const mean = sample => sample.reduce((sum, x) => sum + x, 0) / sample.length
  // TODO 1: sample variance: sum of (x − mean)² divided by (n − 1), not by n.
  const variance = (sample, m) => 0
  const meanA = mean(a)
  const meanB = mean(b)
  // TODO 2: standard error = sqrt(var(a)/na + var(b)/nb); return null when it is 0.
  const standardError = 1
  // TODO 3: round to 3 decimals with Math.round(t * 1000) / 1000.
  return meanA - meanB
}
