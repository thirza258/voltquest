// One-time pad XOR: c = m XOR k, and the same key decrypts because (m XOR k) XOR k = m.
function otpXor(messageHex, keyHex) {
  const isHexBytes = value => typeof value === 'string' && value.length % 2 === 0 && /^[0-9a-fA-F]*$/.test(value)
  if (!isHexBytes(messageHex) || !isHexBytes(keyHex) || messageHex.length !== keyHex.length) return null
  let out = ''
  for (let i = 0; i < messageHex.length; i += 2) {
    const byte = parseInt(messageHex.slice(i, i + 2), 16) ^ parseInt(keyHex.slice(i, i + 2), 16)
    out += byte.toString(16).padStart(2, '0')
  }
  return out
}
