"""Shamir secret sharing for a real AES-256-GCM key, plus the course's worked numbers and Feldman checks.

The Shamir code below is an EDUCATIONAL implementation written for this course: it shows every step
(random polynomial, shares, Lagrange interpolation). Production systems should use a reviewed
secret-sharing or threshold library and protect shares at rest and in transit. The Feldman part uses the
TOY group p = 2039, q = 1019, g = 4 and offers no real security.

Real operations use pyca/cryptography (>= 50): an AES-256-GCM key is split 3-of-5 over the prime field
p = 2^521 - 1, every 3-share subset rebuilds it and decrypts a test message, and 2 shares do not.
No network, no files written.
"""
import itertools
import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

M521 = 2 ** 521 - 1          # a Mersenne prime, larger than any 256-bit key


def probably_prime(n, rounds=24):
    """Miller-Rabin with random bases (error probability below 4^-rounds)."""
    if n < 4:
        return n in (2, 3)
    d, r = n - 1, 0
    while d % 2 == 0:
        d, r = d // 2, r + 1
    for _ in range(rounds):
        x = pow(2 + secrets.randbelow(n - 3), d, n)
        if x in (1, n - 1):
            continue
        for _ in range(r - 1):
            x = x * x % n
            if x == n - 1:
                break
        else:
            return False
    return True


def split(secret, k, n, p, coefficients=None):
    """Shares (i, f(i)) for i = 1..n of f(x) = secret + a1 x + ... + a_(k-1) x^(k-1) mod p."""
    if not 0 <= secret < p or not 1 < k <= n < p:
        raise ValueError("need 0 <= secret < p and 1 < k <= n < p")
    if coefficients is None:
        coefficients = [secrets.randbelow(p) for _ in range(k - 1)]   # CSPRNG, fresh per secret
    poly = [secret] + list(coefficients)
    return [(i, sum(a * pow(i, e, p) for e, a in enumerate(poly)) % p) for i in range(1, n + 1)]


def combine(shares, p):
    """Lagrange interpolation at x = 0."""
    xs = [x for x, _ in shares]
    if not shares or len(set(xs)) != len(xs) or any(not 0 < x < p for x in xs):
        raise ValueError("shares need distinct non-zero x-values")
    secret = 0
    for j, (xj, yj) in enumerate(shares):
        weight = 1
        for m, (xm, _) in enumerate(shares):
            if m != j:
                weight = weight * xm * pow(xm - xj, -1, p) % p
        secret = (secret + yj * weight) % p
    return secret


def course_numbers():
    p = 7919
    assert probably_prime(p)
    shares = split(1234, 3, 5, p, coefficients=[166, 94])
    assert shares == [(1, 1494), (2, 1942), (3, 2578), (4, 3402), (5, 4414)]
    assert all(combine(list(subset), p) == 1234 for subset in itertools.combinations(shares, 3))
    assert combine(shares, p) == 1234
    weights = [15 * pow(8, -1, p) % p, -5 * pow(4, -1, p) % p, 3 * pow(8, -1, p) % p]
    assert weights == [6931, 5938, 2970]
    assert combine([(1, 1494), (3, 2578)], p) == 952            # two shares: a line, not the secret
    # Every candidate secret fits exactly one parabola through (1, 1494) and (3, 2578).
    for candidate in (0, 952, 1234, 7000):
        a2 = (candidate - 952) * pow(3, -1, p) % p
        a1 = (1494 - candidate - a2) % p
        assert split(candidate, 3, 3, p, coefficients=[a1, a2])[0::2] == [(1, 1494), (3, 2578)]
    print("toy  f(x) = 1234 + 166x + 94x^2 mod 7919: shares 1494, 1942, 2578, 3402, 4414")
    print("toy  all 10 three-share subsets give 1234; weights for {1,3,5} = 6931, 5938, 2970; two shares give 952")


def feldman_toy():
    P, Q, G = 2039, 1019, 4
    coefficients = [123, 45, 67]
    commitments = [pow(G, a, P) for a in coefficients]
    assert commitments == [572, 1490, 924]
    shares = split(123, 3, 5, Q, coefficients=[45, 67])
    assert shares == [(1, 235), (2, 481), (3, 861), (4, 356), (5, 1004)]

    def check(i, value):
        expected = 1
        for j, c in enumerate(commitments):
            expected = expected * pow(c, i ** j, P) % P
        return pow(G, value, P) == expected

    assert all(check(i, y) for i, y in shares)
    assert not check(2, 482)                                   # a forged share is detected
    print("toy  Feldman commitments 572, 1490, 924 verify every share; share (2, 482) is rejected")


def real_key():
    assert probably_prime(M521)
    key = AESGCM.generate_key(bit_length=256)
    nonce = secrets.token_bytes(12)
    sealed = AESGCM(key).encrypt(nonce, b"backup catalogue v7", b"archive-key-1")
    shares = split(int.from_bytes(key, "big"), 3, 5, M521)
    for subset in itertools.combinations(shares, 3):
        rebuilt = combine(list(subset), M521).to_bytes(32, "big")
        assert AESGCM(rebuilt).decrypt(nonce, sealed, b"archive-key-1") == b"backup catalogue v7"
    failures = 0
    for pair in itertools.combinations(shares, 2):
        value = combine(list(pair), M521)
        try:
            AESGCM(value.to_bytes(32, "big")).decrypt(nonce, sealed, b"archive-key-1")
        except (OverflowError, InvalidTag):                    # not even 256 bits, or the wrong key
            failures += 1
    assert failures == 10
    print("real AES-256-GCM key split 3-of-5 over 2^521 - 1: all 10 triples decrypt, all 10 pairs fail")


def main():
    course_numbers()
    feldman_toy()
    real_key()
    print("PASS crypto-secret-sharing")


if __name__ == "__main__":
    main()
