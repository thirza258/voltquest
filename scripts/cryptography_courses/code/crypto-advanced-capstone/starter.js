// Guided mode: canonical JSON for signing (RFC 8785 style). Two parties that sign or hash the same
// header must produce exactly the same bytes, whatever order their JSON libraries use for keys.
function canonicalJson(value) {
  // Primitives (strings, numbers, true, false and null) are written exactly as JSON.stringify writes them.
  // typeof null is 'object', so null is tested first.
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    // TODO 1: canonicalize every element with a recursive call and join them with commas inside [ ].
    //         Keep the original order of the elements.
    return JSON.stringify(value)
  }
  // TODO 2: sort Object.keys(value) (the default sort compares UTF-16 code units, as RFC 8785 requires),
  //         write each property as JSON.stringify(key) + ':' + canonicalJson(value[key]),
  //         and join the properties with commas inside { }.
  return JSON.stringify(value)
}
