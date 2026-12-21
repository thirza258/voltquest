"""crypto-protocols companion: Diffie-Hellman, X25519 and authenticated key exchange.

TOY CODE WARNING: section 1 runs finite-field Diffie-Hellman in the course's three teaching groups
(p = 23, 2039 and 1000003). These groups are tiny and their generators are primitive roots, so the
secret exponents leak and are found by brute force. They are for learning only, never for real keys.

Sections 2 and 3 use pyca cryptography (X25519, Ed25519, HKDF-SHA-256), checked against RFC 7748,
RFC 8032 and RFC 5869 vectors, to build a signed ephemeral key exchange (the SIGMA pattern) and show
that it detects the man-in-the-middle that breaks the unauthenticated exchange.

Requires Python 3.11+ and cryptography 50+ (pip install 'cryptography>=50'). No network, no files.
Run: python3 crypto-protocols.py
"""
import hashlib

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

RAW = serialization.Encoding.Raw, serialization.PublicFormat.Raw


# --- 1. Toy finite-field Diffie-Hellman (teaching values) -------------------------------------------------
def prime_factors(n):
    factors, d = [], 2
    while d * d <= n:
        while n % d == 0:
            if d not in factors:
                factors.append(d)
            n //= d
        d += 1
    if n > 1:
        factors.append(n)
    return factors


def order(g, p):
    result = p - 1
    for q in prime_factors(p - 1):
        while result % q == 0 and pow(g, result // q, p) == 1:
            result //= q
    return result


for p, g in [(23, 5), (2039, 7), (1000003, 2)]:
    factors = prime_factors(p - 1)
    small = factors[:-1]                                # every factor below the largest prime factor
    assert order(g, p) == p - 1                         # every lab generator is a primitive root
    print("p = %-7d g = %d: order of g = p - 1 = %s; A leaks the secret mod %s, the rest lives in a "
          "subgroup of prime order %d" % (p, g, " x ".join(map(str, factors)), " and ".join(map(str, small)),
                                          factors[-1]))

p, g, a, b = 23, 5, 6, 15
A, B = pow(g, a, p), pow(g, b, p)
assert (A, B) == (8, 19) and pow(B, a, p) == pow(A, b, p) == 2
assert pow(A, (p - 1) // 2, p) == 1 and pow(B, (p - 1) // 2, p) == p - 1     # a even, b odd
found = next(x for x in range(1, p - 1) if pow(g, x, p) == A)               # the eavesdropper's search
assert found == 6 and pow(B, found, p) == 2
print("Toy exchange: A = 8, B = 19, shared secret 2; brute force finds a = 6 and the same secret")

m = 3                                                                        # Mallory's secret
M = pow(g, m, p)
alice_key, bob_key = pow(M, a, p), pow(M, b, p)
assert (M, alice_key, bob_key) == (10, 6, 5)
assert (pow(A, m, p), pow(B, m, p)) == (alice_key, bob_key)
print("Man in the middle: Alice holds 6, Bob holds 5, and Mallory computes both")

# --- 2. Known-answer tests: RFC 7748 X25519 and RFC 8032 Ed25519 --------------------------------------------
alice_x = X25519PrivateKey.from_private_bytes(
    bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"))
bob_x = X25519PrivateKey.from_private_bytes(
    bytes.fromhex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb"))
assert alice_x.public_key().public_bytes(*RAW).hex() == \
    "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"
assert bob_x.public_key().public_bytes(*RAW).hex() == \
    "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f"
shared = alice_x.exchange(bob_x.public_key())
assert shared == bob_x.exchange(alice_x.public_key())
assert shared.hex() == "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
print("X25519 matches RFC 7748 section 6.1 (both public keys and the shared secret)")

ed_kat = Ed25519PrivateKey.from_private_bytes(
    bytes.fromhex("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"))
assert ed_kat.public_key().public_bytes(*RAW).hex() == \
    "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
assert ed_kat.sign(b"").hex() == ("e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155"
                                  "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b")
print("Ed25519 matches RFC 8032 section 7.1 TEST 1")

okm = HKDF(algorithm=hashes.SHA256(), length=42, salt=bytes.fromhex("000102030405060708090a0b0c"),
           info=bytes.fromhex("f0f1f2f3f4f5f6f7f8f9")).derive(bytes.fromhex("0b" * 22))
assert okm.hex() == "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"
print("HKDF-SHA-256 matches RFC 5869 test case 1")


# --- 3. Signed ephemeral X25519 (SIGMA pattern) for the fictional Brightwater Courier app -------------------
class Party:
    def __init__(self, name):
        self.name = name.encode()
        self.identity = Ed25519PrivateKey.generate()          # long-term signing key
        self.ephemeral = X25519PrivateKey.generate()          # fresh for every session

    def share(self):
        return self.ephemeral.public_key().public_bytes(*RAW)


def transcript(initiator, responder, share_i, share_r):
    return b"|".join([b"brightwater-ake v1", initiator, responder, share_i, share_r])


def session_keys(secret, transcript_bytes):
    if secret == bytes(32):
        raise ValueError("all-zero shared secret: abort")
    salt = hashlib.sha256(transcript_bytes).digest()
    return {label: HKDF(algorithm=hashes.SHA256(), length=32, salt=salt, info=b"brightwater v1 " + label)
            .derive(secret) for label in (b"c2s", b"s2c", b"confirm")}


phone, server = Party("phone"), Party("server")
pinned = {b"phone": phone.identity.public_key(), b"server": server.identity.public_key()}   # trust anchors

# Honest run: each side signs the full transcript (both identities, both shares).
t = transcript(phone.name, server.name, phone.share(), server.share())
sig_phone, sig_server = phone.identity.sign(t), server.identity.sign(t)
pinned[b"server"].verify(sig_server, t)
pinned[b"phone"].verify(sig_phone, t)
keys_phone = session_keys(phone.ephemeral.exchange(X25519PublicKey.from_public_bytes(server.share())), t)
keys_server = session_keys(server.ephemeral.exchange(X25519PublicKey.from_public_bytes(phone.share())), t)
assert keys_phone == keys_server and keys_phone[b"c2s"] != keys_phone[b"s2c"]
print("Authenticated exchange: signatures verify, both sides derive the same per-direction keys")

# Attack: Mallory swaps both ephemeral shares for her own.
mallory = Party("mallory")
t_phone = transcript(phone.name, server.name, phone.share(), mallory.share())     # what the phone saw
t_server = transcript(phone.name, server.name, mallory.share(), server.share())   # what the server saw
unauth_phone = session_keys(phone.ephemeral.exchange(X25519PublicKey.from_public_bytes(mallory.share())), t_phone)
unauth_server = session_keys(server.ephemeral.exchange(X25519PublicKey.from_public_bytes(mallory.share())), t_server)
assert unauth_phone != unauth_server                    # two different sessions, both known to Mallory
assert unauth_phone == session_keys(mallory.ephemeral.exchange(X25519PublicKey.from_public_bytes(phone.share())), t_phone)

detected = 0
for verifier, signature, view in [(pinned[b"server"], server.identity.sign(t_server), t_phone),
                                  (pinned[b"phone"], phone.identity.sign(t_phone), t_server),
                                  (pinned[b"phone"], mallory.identity.sign(t_server), t_server)]:
    try:
        verifier.verify(signature, view)
    except InvalidSignature:
        detected += 1
assert detected == 3
print("Man in the middle: without signatures Mallory holds both keys; with signed transcripts all checks fail")

print("PASS crypto-protocols")
