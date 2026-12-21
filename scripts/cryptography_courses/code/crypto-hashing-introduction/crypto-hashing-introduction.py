"""crypto-hashing-introduction.py - SHA-256 and SHA3-256 with standard implementations.

Run: python3 crypto-hashing-introduction.py   (Python 3.11+, pip install 'cryptography>=50')

Production-oriented: digests come from hashlib (OpenSSL) and are cross-checked with pyca/cryptography
against the published FIPS 180-4 and FIPS 202 examples. Files are hashed in chunks, so memory use stays
small for any file size. The truncated-digest birthday search and the PIN search are demonstrations of
attacks, not tools: a plain hash is not encryption and not a MAC (use HMAC, course 13, or AEAD, course 10).
"""

import hashlib
import hmac
import io
import secrets

from cryptography.hazmat.primitives import hashes

SHA256_VECTORS = {  # NIST SHA-256 examples; one million "a" is FIPS 180-2 Appendix B.3
    b"abc": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    b"": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq":
        "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    b"a" * 1_000_000: "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
}
SHA3_256_VECTORS = {  # known answers; the empty message is NIST's 0-bit FIPS 202 example
    b"abc": "3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532",
    b"": "a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a",
}


def check(label, condition):
    if not condition:
        raise SystemExit("FAIL: " + label)
    print("ok  " + label)


def sha256_stream(stream, chunk_size=64 * 1024):
    """Hash a binary stream in chunks, as an integrity tool hashes a large file."""
    digest = hashlib.sha256()
    while chunk := stream.read(chunk_size):
        digest.update(chunk)
    return digest.hexdigest()


def differing_bits(hex_a, hex_b):
    return bin(int(hex_a, 16) ^ int(hex_b, 16)).count("1")


def pyca_digest(algorithm, data):
    h = hashes.Hash(algorithm)
    h.update(data)
    return h.finalize().hex()


def main():
    # Lesson 1: fixed, published test vectors.
    for message, expected in SHA256_VECTORS.items():
        label = message[:20].decode() + ("..." if len(message) > 20 else "")
        check("SHA-256(%r) matches the published value" % label,
              hashlib.sha256(message).hexdigest() == expected == pyca_digest(hashes.SHA256(), message))
    for message, expected in SHA3_256_VECTORS.items():
        check("SHA3-256(%r) matches the published value" % message.decode(),
              hashlib.sha3_256(message).hexdigest() == expected == pyca_digest(hashes.SHA3_256(), message))

    # Lesson 2: fixed length and the avalanche effect.
    big = secrets.token_bytes(3 * 1024 * 1024 + 7)
    check("a 3 MiB stream hashed in chunks equals the one-shot digest, still 64 hex digits",
          sha256_stream(io.BytesIO(big)) == hashlib.sha256(big).hexdigest() == hashlib.file_digest(io.BytesIO(big), "sha256").hexdigest())
    check("'abc' versus 'abb' (one input bit): 124 of 256 digest bits differ",
          differing_bits(hashlib.sha256(b"abc").hexdigest(), hashlib.sha256(b"abb").hexdigest()) == 124)
    total, trials = 0, 1000
    for _ in range(trials):
        message = bytearray(secrets.token_bytes(64))
        before = hashlib.sha256(message).hexdigest()
        bit = secrets.randbelow(512)
        message[bit // 8] ^= 1 << (bit % 8)
        total += differing_bits(before, hashlib.sha256(message).hexdigest())
    print("    average over %d random one-bit flips: %.1f differing bits (ideal 128)" % (trials, total / trials))
    check("random one-bit flips change about half of the output bits", 124 < total / trials < 132)

    # Lesson 3: the birthday bound on truncated digests (24 bits: about 2^12 attempts, not 2^24).
    seen, attempt = {}, 0
    while True:
        prefix = hashlib.sha256(b"note-%d" % attempt).digest()[:3]
        if prefix in seen:
            break
        seen[prefix] = attempt
        attempt += 1
    print("    24-bit collision: note-%d and note-%d after %d attempts" % (seen[prefix], attempt, attempt + 1))
    check("the 24-bit search ends after 4442 attempts, near 2^12 and far below 2^24",
          (seen[prefix], attempt + 1) == (419, 4442))

    # Lesson 4: a hash is not encryption and not a MAC.
    leaked = hashlib.sha256(b"4821").hexdigest()
    recovered = [pin for pin in ("%04d" % n for n in range(10_000)) if hashlib.sha256(pin.encode()).hexdigest() == leaked]
    check("an unsalted SHA-256 of a 4-digit PIN falls to 10,000 guesses", recovered == ["4821"])
    message, forged = b"TRANSFER 100 TO ALICE", b"TRANSFER 900 TO ALICE"
    tag = hashlib.sha256(message).hexdigest()
    attacker_tag = hashlib.sha256(forged).hexdigest()  # anyone can recompute a keyless digest
    check("a keyless SHA-256 'tag' is recomputed by the attacker and accepted",
          hmac.compare_digest(attacker_tag, hashlib.sha256(forged).hexdigest()) and tag != attacker_tag)
    key = secrets.token_bytes(32)
    good = hmac.new(key, message, hashlib.sha256).digest()
    guess = hmac.new(secrets.token_bytes(32), forged, hashlib.sha256).digest()  # attacker lacks the key
    check("an HMAC-SHA-256 tag needs the shared key, so the forged message is rejected",
          not hmac.compare_digest(guess, hmac.new(key, forged, hashlib.sha256).digest())
          and hmac.compare_digest(good, hmac.new(key, message, hashlib.sha256).digest()))
    print("PASS crypto-hashing-introduction")


if __name__ == "__main__":
    main()
