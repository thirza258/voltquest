"""Public-key cryptography companion for the VoltQuest course crypto-public-key.

Part 1 is TOY RSA with the textbook numbers p = 61, q = 53: a 12-bit modulus that anyone can factor. It
only re-checks the arithmetic of the lessons and is never secure. Parts 2-4 are production-oriented and use
pyca/cryptography (pip install 'cryptography>=50'): RSA-OAEP with a 3072-bit key, hybrid encryption in
which RSA-OAEP wraps an AES-256-GCM key, and X25519 checked against RFC 7748. No files, no network.

RSA, ECDH and ECDSA are quantum-vulnerable: NIST IR 8547 deprecates them after 2030 and disallows them
after 2035. ML-KEM (FIPS 203) is the key-establishment replacement.
"""

import os
from math import gcd

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa, x25519
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

OAEP = padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None)


def toy_rsa() -> None:
    """TOY: the lesson numbers. Never use textbook RSA or numbers this small."""
    p, q, e = 61, 53, 17
    n, phi = p * q, (p - 1) * (q - 1)
    assert (n, phi, gcd(e, phi)) == (3233, 3120, 1)
    d = pow(e, -1, phi)
    assert d == 2753 and e * d % phi == 1
    c = pow(65, e, n)
    assert c == 2790 and pow(c, d, n) == 65
    dp, dq, q_inv = d % (p - 1), d % (q - 1), pow(q, -1, p)
    m1, m2 = pow(c, dp, p), pow(c, dq, q)
    assert (dp, dq, q_inv, m1, m2) == (53, 49, 38, 4, 12)
    assert m2 + (q_inv * (m1 - m2) % p) * q == 65
    forged = c * pow(2, e, n) % n  # malleability: multiply the ciphertext, double the plaintext
    assert forged == 3017 and pow(forged, d, n) == 130
    assert gcd(3, phi) == 3  # e = 3 has no inverse for these primes
    print("toy RSA: n = 3233, phi = 3120, d = 2753, 65 -> 2790 -> 65; CRT and malleability (3017 -> 130) checked")


def rsa_oaep() -> rsa.RSAPrivateKey:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    public_key = private_key.public_key()
    message = b"wire 250 to account 7 (Lakeside Pottery Cooperative)"
    first, second = public_key.encrypt(message, OAEP), public_key.encrypt(message, OAEP)
    assert first != second and len(first) == len(second) == 384
    assert private_key.decrypt(first, OAEP) == private_key.decrypt(second, OAEP) == message
    print("RSA-3072-OAEP-SHA256: same message, two different 384-byte ciphertexts, both decrypt")

    limit = 384 - 2 * 32 - 2  # k - 2*hLen - 2 (RFC 8017)
    public_key.encrypt(bytes(limit), OAEP)
    try:
        public_key.encrypt(bytes(limit + 1), OAEP)
    except ValueError:
        print(f"OAEP limit: {limit} bytes fit, {limit + 1} bytes are refused -> use hybrid encryption for data")
    else:
        raise AssertionError("OAEP accepted a message above its limit")

    tampered = bytearray(first)
    tampered[100] ^= 0x01
    try:
        private_key.decrypt(bytes(tampered), OAEP)
    except ValueError:
        print("a modified OAEP ciphertext is rejected")
    else:
        raise AssertionError("tampered OAEP ciphertext accepted")
    return private_key


def hybrid(private_key: rsa.RSAPrivateKey) -> None:
    """Sender: fresh AES-256-GCM key for the data, RSA-OAEP for the key. Receiver: the reverse."""
    public_key = private_key.public_key()
    document = b"Annual maintenance plan, Harbour Street Library\n" * 20000  # about 1 MB
    data_key, nonce = AESGCM.generate_key(bit_length=256), os.urandom(12)
    envelope = {
        "wrapped_key": public_key.encrypt(data_key, OAEP),
        "nonce": nonce,
        "ciphertext": AESGCM(data_key).encrypt(nonce, document, b"hybrid-v1"),
    }
    unwrapped = private_key.decrypt(envelope["wrapped_key"], OAEP)
    assert AESGCM(unwrapped).decrypt(envelope["nonce"], envelope["ciphertext"], b"hybrid-v1") == document
    damaged = bytearray(envelope["ciphertext"])
    damaged[-1] ^= 0x01
    try:
        AESGCM(unwrapped).decrypt(nonce, bytes(damaged), b"hybrid-v1")
    except InvalidTag:
        pass
    else:
        raise AssertionError("tampered hybrid ciphertext accepted")
    print(f"hybrid: {len(document):,} bytes under AES-256-GCM, key wrapped in {len(envelope['wrapped_key'])} bytes "
          "of RSA-OAEP; tampering detected")


def x25519_rfc7748() -> None:
    raw = serialization.Encoding.Raw, serialization.PublicFormat.Raw
    alice = x25519.X25519PrivateKey.from_private_bytes(
        bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"))
    bob = x25519.X25519PrivateKey.from_private_bytes(
        bytes.fromhex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb"))
    assert alice.public_key().public_bytes(*raw).hex() == "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"
    assert bob.public_key().public_bytes(*raw).hex() == "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f"
    shared = alice.exchange(bob.public_key())
    assert shared == bob.exchange(alice.public_key())
    assert shared.hex() == "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
    print("X25519 (RFC 7748 6.1): 32-byte public keys, both sides derive", shared.hex()[:16] + "...")

    a, b = x25519.X25519PrivateKey.generate(), x25519.X25519PrivateKey.generate()
    assert a.exchange(b.public_key()) == b.exchange(a.public_key())
    print("fresh X25519 pair agrees; a 32-byte curve key gives about the security of 3072-bit RSA")


def main() -> None:
    toy_rsa()
    private_key = rsa_oaep()
    hybrid(private_key)
    x25519_rfc7748()
    print("NIST IR 8547: RSA and ECC deprecated after 2030, disallowed after 2035; plan for ML-KEM (FIPS 203)")
    print("PASS crypto-public-key")


if __name__ == "__main__":
    main()
