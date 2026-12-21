// Guided mode: a tiny rule-based reviewer. Each rule is [id, RegExp]; the list is already in
// alphabetical order, so keeping the ids of the patterns that match gives a sorted result.
function reviewSource(source) {
  if (typeof source !== 'string') return null
  const rules = [
    ['ecb-mode', /-ecb['"`]/i],
    // TODO 1: hardcoded-secret: a name containing key, secret, password or token, then = or :,
    //         then a quoted string of at least 12 characters.
    ['hardcoded-secret', null],
    ['math-random', /Math\.random\s*\(/i],
    // TODO 2: static-iv: a name ending in iv or nonce, then =, then Buffer.alloc( or a quote.
    ['static-iv', null],
    // TODO 3: tag-equality: ==, ===, != or !== directly before or after a name ending in tag, mac or signature.
    ['tag-equality', null],
    ['weak-hash', /createHash\(\s*['"`](md5|sha1)['"`]/i],
  ]
  return rules.filter(([, pattern]) => pattern !== null && pattern.test(source)).map(([id]) => id)
}
