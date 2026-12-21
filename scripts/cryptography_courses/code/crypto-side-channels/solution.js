// Welch's t statistic for two samples of timing measurements (TVLA / dudect style leakage test).
// t = (mean(a) − mean(b)) / sqrt(var(a)/na + var(b)/nb), with sample variances (divide by n − 1).
// |t| > 4.5 is the usual threshold for "leakage detected".
function welchT(a, b) {
  const valid = sample => Array.isArray(sample) && sample.length >= 2 && sample.every(Number.isFinite)
  if (!valid(a) || !valid(b)) return null
  const mean = sample => sample.reduce((sum, x) => sum + x, 0) / sample.length
  const variance = (sample, m) => sample.reduce((sum, x) => sum + (x - m) ** 2, 0) / (sample.length - 1)
  const meanA = mean(a)
  const meanB = mean(b)
  const standardError = Math.sqrt(variance(a, meanA) / a.length + variance(b, meanB) / b.length)
  if (standardError === 0) return null
  return Math.round(((meanA - meanB) / standardError) * 1000) / 1000
}
