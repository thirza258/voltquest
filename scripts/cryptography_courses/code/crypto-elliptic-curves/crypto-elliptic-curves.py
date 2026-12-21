"""Elliptic curve cryptography: a toy curve next to real X25519, Ed25519 and P-256.

Part 1 is a TOY. It implements textbook affine arithmetic on y^2 = x^3 + 2x + 3 over F_97 only to
check the course's worked numbers. It uses a 7-bit field, is not constant time and must never be used
for real keys.

Part 2 uses pyca/cryptography (>= 50) for real operations and asserts published values:
RFC 7748 section 6.1 (X25519), RFC 8032 section 7.1 (Ed25519) and the P-256 base point of
NIST SP 800-186. No network, no files written.
"""
import math

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, x25519
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

RAW = serialization.Encoding.Raw
RAW_PUBLIC = serialization.PublicFormat.Raw


# ---------------------------------------------------------------- Part 1: toy curve (educational only)
class ToyCurve:
    """y^2 = x^3 + ax + b over F_p. None is the point at infinity. NOT constant time."""

    def __init__(self, p, a, b):
        assert (4 * a ** 3 + 27 * b ** 2) % p != 0, "singular curve"
        self.p, self.a, self.b = p, a, b

    def on_curve(self, point):
        if point is None:
            return True
        x, y = point
        return 0 <= x < self.p and 0 <= y < self.p and (y * y - (x ** 3 + self.a * x + self.b)) % self.p == 0

    def add(self, P, Q):
        if not (self.on_curve(P) and self.on_curve(Q)):
            raise ValueError("invalid point")
        if P is None:
            return Q
        if Q is None:
            return P
        (x1, y1), (x2, y2), p = P, Q, self.p
        if x1 == x2 and (y1 + y2) % p == 0:
            return None
        if P == Q:
            lam = (3 * x1 * x1 + self.a) * pow(2 * y1, -1, p) % p
        else:
            lam = (y2 - y1) * pow(x2 - x1, -1, p) % p
        x3 = (lam * lam - x1 - x2) % p
        return (x3, (lam * (x1 - x3) - y1) % p)

    def mul(self, k, P):
        """Double-and-add, most significant bit first. Leaks k through timing: teaching only."""
        result = None
        for bit in bin(k)[2:]:
            result = self.add(result, result)
            if bit == "1":
                result = self.add(result, P)
        return result

    def points(self):
        return [None] + [(x, y) for x in range(self.p) for y in range(self.p) if self.on_curve((x, y))]

    def order(self, P):
        n, R = 1, P
        while R is not None:
            R, n = self.add(R, P), n + 1
        return n


def toy_part():
    E = ToyCurve(97, 2, 3)
    P, Q = (3, 6), (80, 10)
    assert E.on_curve(P) and E.on_curve(Q)
    assert E.add(P, Q) == (80, 87)
    assert E.add(P, P) == (80, 10) == Q          # Q is 2P
    assert E.mul(7, P) == (80, 10)               # 7P = 2P because P has order 5
    assert E.order(P) == 5
    points = E.points()
    assert len(points) == 100                    # 99 affine points + the point at infinity
    assert abs(len(points) - (E.p + 1)) <= 2 * math.sqrt(E.p)   # Hasse bound
    assert [pt for pt in points[1:] if pt[1] == 0] == [(30, 0), (68, 0), (96, 0)]
    assert max(E.order(pt) for pt in points[1:]) == 50          # not cyclic: Z/2 x Z/50
    # Toy ECDH on base point P: only 5 possible shared points, so it is trivially breakable.
    A, B = E.mul(13, P), E.mul(29, P)
    assert E.mul(13, B) == E.mul(29, A) == E.mul(377 % 5, P) == (80, 10)
    # Invalid-curve point: (1, 28) lies on y^2 = x^3 + 2x + 5, not on our curve, and is rejected.
    try:
        E.add((1, 28), P)
        raise AssertionError("invalid point accepted")
    except ValueError:
        pass
    # A toy curve with a prime number of points: every point except infinity generates the group.
    F = ToyCurve(17, 2, 2)
    assert len(F.points()) == 19 and F.order((5, 1)) == 19
    print("toy  y^2 = x^3 + 2x + 3 over F_97: P + Q = (80, 87), 2P = (80, 10), 7P = (80, 10)")
    print("toy  ord(P) = 5, #E = 100 = 2^2 * 5^2 (Hasse range 79..117), group Z/2 x Z/50")
    print("toy  y^2 = x^3 + 2x + 2 over F_17 has 19 points (prime order)")


# ---------------------------------------------------------------- Part 2: standard curves (pyca/cryptography)
def x25519_part():
    # RFC 7748 section 6.1 test vector.
    a = bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
    a_pub = "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"
    b = bytes.fromhex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb")
    b_pub = "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f"
    shared = "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
    alice = x25519.X25519PrivateKey.from_private_bytes(a)
    bob = x25519.X25519PrivateKey.from_private_bytes(b)
    assert alice.public_key().public_bytes(RAW, RAW_PUBLIC).hex() == a_pub
    assert bob.public_key().public_bytes(RAW, RAW_PUBLIC).hex() == b_pub
    k1 = alice.exchange(x25519.X25519PublicKey.from_public_bytes(bytes.fromhex(b_pub)))
    k2 = bob.exchange(x25519.X25519PublicKey.from_public_bytes(bytes.fromhex(a_pub)))
    assert k1.hex() == k2.hex() == shared
    # The raw shared secret is input to a KDF, never a key by itself.
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"course demo v1").derive(k1)
    assert len(key) == 32
    print("X25519  RFC 7748 6.1 vector reproduced; shared secret 4a5d9d5b...1742")


def ed25519_part():
    # RFC 8032 section 7.1, TEST 1 (empty message) and TEST 2 (one byte 0x72).
    vectors = [
        ("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
         "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "",
         "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
        ("4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
         "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72",
         "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
    ]
    for secret, public, message, signature in vectors:
        key = ed25519.Ed25519PrivateKey.from_private_bytes(bytes.fromhex(secret))
        assert key.public_key().public_bytes(RAW, RAW_PUBLIC).hex() == public
        sig = key.sign(bytes.fromhex(message))
        assert sig.hex() == signature and len(sig) == 64      # deterministic: same key + message, same signature
        key.public_key().verify(sig, bytes.fromhex(message))
        try:
            key.public_key().verify(sig, bytes.fromhex(message) + b"!")
            raise AssertionError("tampered message accepted")
        except InvalidSignature:
            pass
    print("Ed25519 RFC 8032 TEST 1 and TEST 2 reproduced; a changed message fails verification")


def p256_part():
    curve = ec.SECP256R1()
    # SP 800-186 section 3.2.1.3: the P-256 base point G. The private scalar 1 has public key G.
    gx = 0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296
    gy = 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5
    one = ec.derive_private_key(1, curve).public_key().public_numbers()
    assert (one.x, one.y) == (gx, gy)
    # ECDH between two fresh key pairs: both sides derive the same secret.
    alice, bob = ec.generate_private_key(curve), ec.generate_private_key(curve)
    assert alice.exchange(ec.ECDH(), bob.public_key()) == bob.exchange(ec.ECDH(), alice.public_key())
    # Public keys travel as 65-byte uncompressed points (0x04 || x || y) or 33-byte compressed points.
    encoded = alice.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    compressed = alice.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.CompressedPoint)
    assert len(encoded) == 65 and encoded[0] == 4 and len(compressed) == 33
    # Point validation: a changed y-coordinate is (almost surely) not on the curve and is rejected.
    bad = encoded[:-1] + bytes([encoded[-1] ^ 1])
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(curve, bad)
        raise AssertionError("invalid point accepted")
    except ValueError:
        pass
    # ECDSA signatures with random nonces differ each time and both verify.
    s1, s2 = alice.sign(b"meter reading 42", ec.ECDSA(hashes.SHA256())), alice.sign(b"meter reading 42", ec.ECDSA(hashes.SHA256()))
    assert s1 != s2
    for s in (s1, s2):
        alice.public_key().verify(s, b"meter reading 42", ec.ECDSA(hashes.SHA256()))
    print("P-256   base point matches SP 800-186; ECDH agrees; an off-curve point is rejected")


def main():
    toy_part()
    x25519_part()
    ed25519_part()
    p256_part()
    print("Curve25519 subgroup order 2^252 + 0x14def9dea2f79cd65812631a5cf5d3ed, cofactor 8 (RFC 7748)")
    print("PASS crypto-elliptic-curves")


if __name__ == "__main__":
    main()
