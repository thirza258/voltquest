"""Lattices and Learning With Errors (VoltQuest course crypto-lattice).

TOY CODE: the lattice reduction, Babai's rounding and the Regev LWE scheme below use teaching
parameters (2-D lattices, n <= 8, q = 97). They show the mathematics and how quickly such parameters
fall; they give no security. For real key establishment use a vetted ML-KEM implementation, such as
the one in pyca/cryptography (>= 50) used at the end of this file.

Run: python3 crypto-lattice.py   (no network, writes no files)
"""
import math
import secrets
from fractions import Fraction

from cryptography.hazmat.primitives.asymmetric import mlkem


# ----- 2-D lattices -------------------------------------------------------------------------------
def det(u, v):
    return u[0] * v[1] - u[1] * v[0]


def dot(u, v):
    return u[0] * v[0] + u[1] * v[1]


def hadamard_ratio(u, v):
    """(|det| / (|u| |v|))^(1/n) with n = 2: 1 for an orthogonal basis, close to 0 for a skewed one."""
    return math.sqrt(abs(det(u, v)) / (math.sqrt(dot(u, u)) * math.sqrt(dot(v, v))))


def lagrange_gauss(u, v):
    """Exact 2-D basis reduction; returns the reduced basis and the multipliers used."""
    steps = []
    while True:
        if dot(u, u) > dot(v, v):
            u, v = v, u
        mu = round(Fraction(dot(u, v), dot(u, u)))
        steps.append(mu)
        if mu == 0:
            return u, v, steps
        v = (v[0] - mu * u[0], v[1] - mu * u[1])


def babai_round(u, v, target):
    """Babai's rounding: write the target in the basis, round the coefficients, rebuild the point."""
    d = det(u, v)
    c1 = (target[0] * v[1] - target[1] * v[0]) / d
    c2 = (u[0] * target[1] - u[1] * target[0]) / d
    r1, r2 = round(c1), round(c2)
    point = (r1 * u[0] + r2 * v[0], r1 * u[1] + r2 * v[1])
    dist2 = (target[0] - point[0]) ** 2 + (target[1] - point[1]) ** 2
    return (c1, c2), point, dist2


def lattice_demo():
    b1, b2 = (5, 1), (6, 2)
    target = (Fraction("7.3"), Fraction("4.6"))
    assert det(b1, b2) == 4
    reduced1, reduced2, steps = lagrange_gauss(b1, b2)
    assert (reduced1, reduced2, steps) == ((1, 1), (2, -2), [1, 3, 0]) and abs(det(reduced1, reduced2)) == 4
    assert round(hadamard_ratio(b1, b2), 3) == 0.352 and round(hadamard_ratio(reduced1, reduced2), 9) == 1
    coeffs, point, dist2 = babai_round(b1, b2, target)
    assert coeffs == (Fraction(-13, 4), Fraction(157, 40)) and point == (9, 5) and dist2 == Fraction("3.05")
    coeffs_r, point_r, dist2_r = babai_round(reduced1, reduced2, target)
    assert coeffs_r == (Fraction("5.95"), Fraction("0.675")) and point_r == (8, 4) and dist2_r == Fraction("0.85")
    # (8, 4) really is the closest point: the lattice is {(x, y) : x ≡ y (mod 4)}.
    nearest = min(((x, y) for x in range(0, 16) for y in range(-4, 12) if (x - y) % 4 == 0),
                  key=lambda p: (target[0] - p[0]) ** 2 + (target[1] - p[1]) ** 2)
    assert nearest == (8, 4)
    print("Lattice (5,1),(6,2): det 4, Hadamard ratio %.3f; reduced to %s, %s (ratio 1)" % (
        hadamard_ratio(b1, b2), reduced1, reduced2))
    print("Babai: given basis -> %s at distance %.3f; reduced basis -> %s at distance %.3f" % (
        point, math.sqrt(dist2), point_r, math.sqrt(dist2_r)))


# ----- Toy Regev LWE --------------------------------------------------------------------------------
def inner(a, s, q):
    return sum(x * y for x, y in zip(a, s)) % q


def decrypt_bit(q, s, u, v):
    d = (v - inner(u, s, q)) % q          # Python's % is already non-negative
    return 1 if abs(d - q // 2) < min(d, q - d) else 0


def keygen(n, q, m, bound):
    s = [secrets.randbelow(q) for _ in range(n)]
    samples = []
    for _ in range(m):
        a = [secrets.randbelow(q) for _ in range(n)]
        e = secrets.randbelow(2 * bound + 1) - bound
        samples.append((a, (inner(a, s, q) + e) % q))
    return s, samples


def encrypt_bit(q, samples, bit):
    while True:
        subset = [sample for sample in samples if secrets.randbelow(2)]
        if subset:
            break
    n = len(samples[0][0])
    u = [sum(a[j] for a, _ in subset) % q for j in range(n)]
    v = (sum(b for _, b in subset) + bit * (q // 2)) % q
    return u, v


def failure_rate(n, q, m, bound, keys=20, trials=50):
    """Fraction of wrongly decrypted bits over several fresh keys (the errors are fixed per key)."""
    failures = 0
    for _ in range(keys):
        s, samples = keygen(n, q, m, bound)
        for _ in range(trials):
            bit = secrets.randbelow(2)
            u, v = encrypt_bit(q, samples, bit)
            failures += decrypt_bit(q, s, u, v) != bit
    return failures / (keys * trials)


def brute_force(q, samples, bound):
    """Recover a 3-dimensional secret: guess s0, s1 and the first error, solve for s2, test the rest."""
    (a0, b0), rest = samples[0], samples[1:]
    inv = pow(a0[2], -1, q)
    found = []
    for s0 in range(q):
        for s1 in range(q):
            partial = (b0 - a0[0] * s0 - a0[1] * s1) % q
            for e in range(-bound, bound + 1):
                s2 = (partial - e) * inv % q
                candidate = (s0, s1, s2)
                if all(min((b - inner(a, candidate, q)) % q, (inner(a, candidate, q) - b) % q) <= bound
                       for a, b in rest):
                    found.append(candidate)
    return found


def lwe_demo():
    q, s = 97, [5, 12, 33, 71]
    a1, a3 = [23, 61, 7, 88], [77, 50, 19, 6]
    b1, b3 = (inner(a1, s, q) + 2) % q, (inner(a3, s, q) + 1) % q
    assert (b1, b3) == (53, 2)
    u = [(x + y) % q for x, y in zip(a1, a3)]
    v = (b1 + b3 + q // 2) % q
    assert (u, v) == ([3, 14, 26, 94], 6) and (v - inner(u, s, q)) % q == 51 and decrypt_bit(q, s, u, v) == 1
    assert decrypt_bit(q, s, [22, 38, 57, 70], 42) == 0
    print("Lesson example: u = %s, v = %d decrypts to 1 (d = 51)" % (u, v))

    # 8 samples with |e| <= 2 sum to at most 16 < 97/4, so decryption can never fail.
    assert failure_rate(n=8, q=97, m=8, bound=2) == 0
    typical = failure_rate(n=8, q=97, m=16, bound=2)     # worst case 32 > 24.25, but very unlikely
    noisy = failure_rate(n=8, q=97, m=16, bound=12)      # summed errors often pass q/4
    roomy = failure_rate(n=8, q=3329, m=16, bound=12)
    assert roomy == 0                      # worst case 16 * 12 = 192 < 3329 / 4
    print("Measured failure rates (n = 8, 1000 bits each): q = 97, m = 8, B = 2: 0.000 (guaranteed); "
          "q = 97, m = 16, B = 2: %.3f; q = 97, m = 16, B = 12: %.3f; q = 3329, m = 16, B = 12: 0.000"
          % (typical, noisy))

    secret, samples = keygen(n=3, q=97, m=6, bound=2)
    candidates = brute_force(97, samples, 2)
    assert secret in [list(c) for c in candidates]
    print("Exhaustive search covering all 97^3 = %d secrets (97^2 guesses x 5 errors) recovered s = %s "
          "(%d candidate(s) left)" % (97 ** 3, tuple(secret), len(candidates)))


# ----- The standardized Module-LWE KEM --------------------------------------------------------------
def ml_kem_demo():
    k, du, dv = 3, 10, 4                                  # ML-KEM-768, FIPS 203 Table 2
    key = mlkem.MLKEM768PrivateKey.generate()
    shared, ciphertext = key.public_key().encapsulate()
    assert key.decapsulate(ciphertext) == shared
    assert len(key.public_key().public_bytes_raw()) == 384 * k + 32 == 1184
    assert len(ciphertext) == 32 * (du * k + dv) == 1088 and len(shared) == 32
    print("ML-KEM-768 (Module-LWE, n = 256, q = 3329, k = 3): 1184-byte key, 1088-byte ciphertext, "
          "32-byte shared secret")


if __name__ == "__main__":
    lattice_demo()
    lwe_demo()
    ml_kem_demo()
    print("PASS crypto-lattice")
