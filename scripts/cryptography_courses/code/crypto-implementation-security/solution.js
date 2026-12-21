// A tiny rule-based reviewer, like the lab's code-review tool: it matches text patterns, it does not
// understand the code. Returns the ids of the rules found, in alphabetical order.
function reviewSource(source) {
  if (typeof source !== 'string') return null
  const rules = [
    ['ecb-mode', /-ecb['"`]/i],
    ['hardcoded-secret', /(key|secret|password|token)\w*\s*[:=]\s*['"`][^'"`]{12,}['"`]/i],
    ['math-random', /Math\.random\s*\(/i],
    ['static-iv', /(iv|nonce)\s*=\s*(Buffer\.alloc\(|['"`])/i],
    ['tag-equality', /(tag|mac|signature)\s*[!=]==?|[!=]==?\s*\w*(tag|mac|signature)\b/i],
    ['weak-hash', /createHash\(\s*['"`](md5|sha1)['"`]/i],
  ]
  return rules.filter(([, pattern]) => pattern.test(source)).map(([id]) => id)
}
