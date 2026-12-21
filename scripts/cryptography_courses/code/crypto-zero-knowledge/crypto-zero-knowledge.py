"""Zero-knowledge proofs: Schnorr identification, its simulator and extractor, Fiat-Shamir, Ed25519.

The Schnorr part is a TOY in the teaching group p = 2039, q = 1019, g = 4. Anyone can recover x from
y = g^x mod p by trying all 1019 values, so it only checks the course's numbers and demonstrates the
protocol's properties. Real systems use groups with a prime order of about 256 bits, usually elliptic
curves. Ed25519 (RFC 8032), checked at the end with pyca/cryptography (>= 50), is a Schnorr-type
signature made non-interactive with a hash, the Fiat-Shamir idea. No network, no files written.
"""
import hashlib
import secrets

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ed25519

P, Q, G = 2039, 1019, 4


def is_prime(n):
    return n > 1 and all(n % d for d in range(2, int(n ** 0.5) + 1))


def in_subgroup(v):
    return 0 < v < P and pow(v, Q, P) == 1


def verify(y, t, c, s):
    """Accept (t, c, s) for public key y: membership and range checks first, then g^s = t*y^c."""
    if not (in_subgroup(y) and in_subgroup(t) and 0 <= c < Q and 0 <= s < Q):
        return False
    return pow(G, s, P) == t * pow(y, c, P) % P


def honest_round(x, bits):
    r = 1 + secrets.randbelow(Q - 1)               # fresh secret nonce for every round
    t = pow(G, r, P)
    c = secrets.randbelow(2 ** bits)               # verifier's challenge, 2^bits <= q
    return t, c, (r + c * x) % Q


def cheating_run(y, bits, rounds):
    """A prover without x guesses each challenge in advance and prepares t for that guess."""
    for _ in range(rounds):
        guess, s = secrets.randbelow(2 ** bits), secrets.randbelow(Q)
        t = pow(G, s, P) * pow(pow(y, guess, P), -1, P) % P
        c = secrets.randbelow(2 ** bits)
        if c != guess or not verify(y, t, c, s):   # wrong guess: no valid answer exists for it
            return False
    return True


def simulate(y):
    """Transcripts without x: choose c and s first, then t = g^s * y^(-c)."""
    c, s = secrets.randbelow(Q), secrets.randbelow(Q)
    return pow(G, s, P) * pow(pow(y, c, P), -1, P) % P, c, s


def extract(c1, s1, c2, s2):
    dc = (c1 - c2) % Q
    return None if dc == 0 else (s1 - s2) * pow(dc, -1, Q) % Q


def fs_challenge(y, t, context):
    """Strong Fiat-Shamir: hash the group, the generator, the statement, the commitment and the context."""
    text = "schnorr-nizk|p=%d|q=%d|g=%d|y=%d|t=%d|id=%s" % (P, Q, G, y, t, context)
    return int(hashlib.sha256(text.encode("utf-8")).hexdigest(), 16) % Q


def fs_prove(x, y, context, r=None):
    r = 1 + secrets.randbelow(Q - 1) if r is None else r
    t = pow(G, r, P)
    return t, (r + fs_challenge(y, t, context) * x) % Q


def fs_verify(y, proof, context):
    t, s = proof
    return verify(y, t, fs_challenge(y, t, context), s)


def toy_part():
    assert is_prime(P) and is_prime(Q) and P == 2 * Q + 1
    assert G != 1 and pow(G, Q, P) == 1                   # g generates the subgroup of order q
    x = 567
    y = pow(G, x, P)
    assert y == 1073
    # Lesson 1: a one-bit round with r = 123.
    assert pow(G, 123, P) == 572 and pow(G, 690, P) == 572 * y % P == 17
    # Completeness: honest rounds always verify.
    assert all(verify(y, *honest_round(x, 8)) for _ in range(200))
    # Soundness: a cheater passes one 1-bit round about half the time, ten rounds about 1 in 1024.
    single = sum(cheating_run(y, 1, 1) for _ in range(2000))
    ten = sum(cheating_run(y, 1, 10) for _ in range(4096))
    print("toy  honest: 200/200 rounds verify; cheater: %d/2000 single rounds, %d/4096 ten-round runs (expect ~4)" % (single, ten))
    # Zero knowledge (honest verifier): simulated transcripts verify without x.
    assert all(verify(y, *simulate(y)) for _ in range(200))
    sim_t = pow(G, 100, P) * pow(pow(y, 5, P), -1, P) % P
    assert sim_t == 1361 and verify(y, 1361, 5, 100)       # lesson 2 example
    # Special soundness and the nonce-reuse attack (lesson 3).
    t, s1, s2 = pow(G, 345, P), (345 + 17 * x) % Q, (345 + 300 * x) % Q
    assert (t, s1, s2) == (921, 813, 272) and verify(y, t, 17, s1) and verify(y, t, 300, s2)
    assert extract(17, s1, 300, s2) == x
    assert extract(17, s1, 17, s1) is None
    # Membership matters: p - y has order 2q, has no discrete log to base g, yet passes for even c.
    y_bad = P - y
    assert pow(G, s2, P) == t * pow(y_bad, 300, P) % P and not verify(y_bad, t, 300, s2)
    print("toy  y = 1073; simulator, extractor (x = 567) and subgroup check behave as in the lessons")
    # Fiat-Shamir (lesson 4): the example proof with r = 777 for context 'alice'.
    proof = fs_prove(x, y, "alice", r=777)
    assert proof == (1590, 617) and fs_challenge(y, 1590, "alice") == 839
    assert fs_verify(y, proof, "alice")
    assert not fs_verify(y, proof, "bob")                   # bound to its context: no replay
    assert fs_verify(y, fs_prove(x, y, "carol"), "carol")
    print("NIZK Fiat-Shamir proof (t, s) = (1590, 617) verifies for 'alice' and is rejected for 'bob'")


def ed25519_part():
    # RFC 8032 section 7.1, TEST 3: Ed25519 is a Schnorr-type signature with a hash-derived challenge.
    secret = bytes.fromhex("c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7")
    public = "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025"
    message = bytes.fromhex("af82")
    signature = ("6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac"
                 "18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a")
    key = ed25519.Ed25519PrivateKey.from_private_bytes(secret)
    raw = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    assert raw.hex() == public
    assert key.sign(message).hex() == signature
    key.public_key().verify(bytes.fromhex(signature), message)
    try:
        key.public_key().verify(bytes.fromhex(signature), b"\xaf\x83")
        raise AssertionError("signature accepted for another message")
    except InvalidSignature:
        pass
    print("Ed25519 RFC 8032 TEST 3 reproduced; the signature does not verify for another message")


def main():
    toy_part()
    ed25519_part()
    print("PASS crypto-zero-knowledge")


if __name__ == "__main__":
    main()
