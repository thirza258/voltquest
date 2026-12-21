// Reference solution: Dolev–Yao derivability. Terms are atoms (non-empty strings) or arrays:
// ["pair", x, y], ["senc", m, k], ["aenc", m, key], ["pk", agent], ["sk", agent] with agent an atom.
function canDerive(knowledge, goal) {
  const isTerm = term => {
    if (typeof term === 'string') return term.length > 0
    if (!Array.isArray(term)) return false
    const [tag, ...args] = term
    if (tag === 'pair' || tag === 'senc' || tag === 'aenc') return args.length === 2 && args.every(isTerm)
    if (tag === 'pk' || tag === 'sk') return args.length === 1 && typeof args[0] === 'string' && args[0].length > 0
    return false
  }
  if (!Array.isArray(knowledge) || !knowledge.every(isTerm) || !isTerm(goal)) return null

  const key = term => JSON.stringify(term)
  const known = new Map(knowledge.map(term => [key(term), term]))

  // Synthesis: can the attacker build this term from what it knows?
  const synth = term => {
    if (known.has(key(term))) return true
    if (typeof term === 'string') return false
    const [tag, a, b] = term
    if (tag === 'pair' || tag === 'senc' || tag === 'aenc') return synth(a) && synth(b)
    if (tag === 'pk') return synth(['sk', a])          // pk(X) is computable from sk(X)
    return false                                       // a private key is never built
  }

  // Analysis: split pairs and decrypt with derivable keys until nothing new appears.
  let changed = true
  while (changed) {
    changed = false
    for (const term of [...known.values()]) {
      if (typeof term === 'string') continue
      const [tag, a, b] = term
      const parts = []
      if (tag === 'pair') parts.push(a, b)
      if (tag === 'senc' && synth(b)) parts.push(a)
      if (tag === 'aenc' && Array.isArray(b) && b[0] === 'pk' && synth(['sk', b[1]])) parts.push(a)
      for (const part of parts) {
        if (!known.has(key(part))) {
          known.set(key(part), part)
          changed = true
        }
      }
    }
  }
  return synth(goal)
}
