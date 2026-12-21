// Return HKDF-Expand-Label(secret, label, context, length) from TLS 1.3 (RFC 9846 §7.1) as lowercase hex,
// using Web Crypto HMAC-SHA-256 for HKDF-Expand. Return null for invalid input (see the prompt).
async function hkdfExpandLabel(secretHex, label, contextHex, length) {
  // Your code here.
}
