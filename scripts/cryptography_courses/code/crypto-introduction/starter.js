// One-time pad: XOR every message byte with the key byte at the same position.
// The same function encrypts and decrypts, because (m XOR k) XOR k = m.
function otpXor(messageHex, keyHex) {
  // TODO 1: return null unless both strings contain only 0-9, a-f or A-F, have an even
  //         number of digits and have the same length.

  let out = ''
  for (let i = 0; i < messageHex.length; i += 2) {
    const m = parseInt(messageHex.slice(i, i + 2), 16)
    // TODO 2: read the key byte at the same position and combine it with m using ^ (XOR).
    const c = m
    out += c.toString(16).padStart(2, '0')
  }
  return out
}
