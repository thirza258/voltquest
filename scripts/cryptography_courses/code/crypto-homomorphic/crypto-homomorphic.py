"""Homomorphic encryption: Paillier sums and noise growth (VoltQuest course crypto-homomorphic).

TEACHING CODE. Paillier and the integer (DGHV-style) scheme below are written out to show the
mathematics of computing on encrypted data. They are not constant-time, they do not harden their
inputs, and the small parameters are teaching values only: never use this code to protect real data.
For real work use a maintained library: OpenFHE, Microsoft SEAL or TFHE-rs for FHE, or an audited
Paillier implementation for additive sums.

What it does:
  1. checks the toy Paillier numbers of lesson 2 (p = 293, q = 433) step by step;
  2. generates a MODULUS_BITS-bit Paillier key, sums encrypted readings on a "server" that holds only the
     public key, and measures the size and time overhead against plain integers;
  3. follows the noise of the integer scheme of lesson 4 until decryption is no longer guaranteed.

Run: python3 crypto-homomorphic.py   (standard library only, no network, writes no files)
"""
import math
import secrets
import time

# 2048 bits keeps this demo fast (about 112-bit security). Set 3072 for the course challenge
# (about 128-bit security); prime generation then takes noticeably longer.
MODULUS_BITS = 2048

SMALL_PRIMES = [p for p in range(3, 2000) if all(p % d for d in range(2, int(p ** 0.5) + 1))]


# ----- Paillier with g = n + 1 ---------------------------------------------------------------------
def paillier_keys(p, q):
    """Public key n and private key (lambda, mu) from two primes of equal length."""
    n = p * q
    if p == q or math.gcd(n, (p - 1) * (q - 1)) != 1:
        raise ValueError("p and q must be distinct primes with gcd(n, (p - 1)(q - 1)) = 1")
    lam = math.lcm(p - 1, q - 1)
    mu = pow(lam, -1, n)                 # valid for g = n + 1, since L(g^lambda mod n^2) = lambda mod n
    return n, (lam, mu)


def encrypt(n, m, r=None):
    """c = (1 + m n) r^n mod n^2. A fresh random r is drawn unless a teaching value is given."""
    if not 0 <= m < n:
        raise ValueError("the message must be in 0 .. n - 1")
    n2 = n * n
    if r is None:
        while True:
            r = secrets.randbelow(n - 1) + 1
            if math.gcd(r, n) == 1:
                break
    elif not (0 < r < n and math.gcd(r, n) == 1):
        raise ValueError("r must be in 1 .. n - 1 and coprime to n")
    return (1 + m * n) * pow(r, n, n2) % n2


def decrypt(n, private, c):
    lam, mu = private
    u = pow(c, lam, n * n)
    return (u - 1) // n * mu % n         # L(u) = (u - 1) / n is an exact division


def add(n, c1, c2):
    """E(m1) * E(m2) mod n^2 = E(m1 + m2 mod n). The server needs only n."""
    return c1 * c2 % (n * n)


def scale(n, c, k):
    """E(m)^k mod n^2 = E(k m mod n) for a public integer k."""
    return pow(c, k, n * n)


# ----- prime generation for a realistic key size -----------------------------------------------------
def is_probable_prime(candidate, rounds=10):
    """Miller-Rabin; 10 rounds is ample for random candidates of this size."""
    if candidate < 2:
        return False
    for p in SMALL_PRIMES:
        if candidate % p == 0:
            return candidate == p
    d, s = candidate - 1, 0
    while d % 2 == 0:
        d, s = d // 2, s + 1
    for _ in range(rounds):
        a = secrets.randbelow(candidate - 3) + 2
        x = pow(a, d, candidate)
        if x in (1, candidate - 1):
            continue
        for _ in range(s - 1):
            x = pow(x, 2, candidate)
            if x == candidate - 1:
                break
        else:
            return False
    return True


def random_prime(bits):
    while True:
        candidate = secrets.randbits(bits) | (1 << (bits - 1)) | (1 << (bits - 2)) | 1
        if is_probable_prime(candidate):
            return candidate


# ----- integer (DGHV-style) scheme: secret odd p, c = p q + 2 r + m ----------------------------------
def centred_mod(c, p):
    r = c % p
    return r - p if r > p // 2 else r


def dghv_decrypt(c, p):
    return centred_mod(c, p) % 2


def lesson_two_checks():
    n, private = paillier_keys(293, 433)
    assert (n, n * n, private) == (126869, 16095743161, (31536, 42173))
    assert pow(n + 1, 42, n * n) == 1 + 42 * n == 5328499
    assert pow(17, n, n * n) == 2448436613
    c1, c2 = encrypt(n, 42, r=17), encrypt(n, 58, r=31)
    assert (c1, c2) == (6946069532, 10138860321)
    c = add(n, c1, c2)
    assert c == 9052203707 and pow(c, 31536, n * n) == 13796242537
    assert decrypt(n, private, c) == 100
    assert scale(n, c1, 3) == 8110635443 and decrypt(n, private, scale(n, c1, 3)) == 126
    assert decrypt(n, private, add(n, scale(n, c1, 3), c2)) == 184        # the challenge: 3 m1 + m2
    assert decrypt(n, private, add(n, c1, encrypt(n, 126860, r=5))) == 33  # sums wrap modulo n
    print("Toy Paillier (n = 126869): E(42) * E(58) decrypts to 100, E(42)^3 to 126, the challenge to 184.")


def realistic_paillier():
    started = time.perf_counter()
    p, q = random_prime(MODULUS_BITS // 2), random_prime(MODULUS_BITS // 2)
    while p == q:
        q = random_prime(MODULUS_BITS // 2)
    n, private = paillier_keys(p, q)
    keygen_ms = (time.perf_counter() - started) * 1000
    readings = [secrets.randbelow(10_000) for _ in range(3)]   # three fictional sensor readings

    started = time.perf_counter()
    ciphertexts = [encrypt(n, m) for m in readings]
    encrypt_ms = (time.perf_counter() - started) * 1000
    assert add(n, ciphertexts[0], encrypt(n, 0)) != ciphertexts[0]   # re-randomized, same plaintext

    started = time.perf_counter()
    total = ciphertexts[0]
    for c in ciphertexts[1:]:
        total = add(n, total, c)                               # the server's work: public key only
    weighted = scale(n, total, 3)
    evaluate_ms = (time.perf_counter() - started) * 1000

    started = time.perf_counter()
    assert decrypt(n, private, total) == sum(readings)
    assert decrypt(n, private, weighted) == 3 * sum(readings)
    decrypt_ms = (time.perf_counter() - started) * 1000
    assert decrypt(n, private, add(n, ciphertexts[0], encrypt(n, 0))) == readings[0]

    started = time.perf_counter()
    plain = 3 * sum(readings)
    plain_ms = (time.perf_counter() - started) * 1000
    assert plain == 3 * sum(readings)
    size = ((n * n).bit_length() + 7) // 8
    print(f"{MODULUS_BITS}-bit n: each ciphertext is {size} bytes for a value below 10000 (2 bytes in plaintext).")
    print(f"  key generation {keygen_ms:.0f} ms, 3 encryptions {encrypt_ms:.1f} ms, "
          f"evaluation {evaluate_ms:.2f} ms, 2 decryptions {decrypt_ms:.1f} ms, plain sum {plain_ms:.4f} ms")
    print("  (2048 bits give about 112-bit security; set MODULUS_BITS = 3072 for 128-bit security)")


def noise_growth():
    # Lesson 4 numbers: secret p = 1009, noise 7 and 11, then a third factor with noise 9.
    p = 1009
    c1, c2, c3 = p * 50 + 2 * 3 + 1, p * 61 + 2 * 5 + 1, p * 40 + 2 * 4 + 1
    assert (c1, c2, c3) == (50457, 61560, 40369)
    assert (c1 + c2) % p == 18 and dghv_decrypt(c1 + c2, p) == 0      # XOR
    assert (c1 * c2) % p == 77 and dghv_decrypt(c1 * c2, p) == 1      # AND
    assert (c1 * c2 * c3) % p == 693 and dghv_decrypt(c1 * c2 * c3, p) == 0   # noise 693 > p/2: wrong
    print("DGHV toy (p = 1009): noise 7, 11 -> product noise 77 decrypts; times noise 9 -> 693 > 504 fails.")

    # A random run: 64-bit odd secret, 4-bit fresh noise, repeated multiplication by fresh encryptions of 1.
    secret = secrets.randbits(64) | (1 << 63) | 1
    def fresh(bit):
        r = secrets.randbelow(8)                      # 2r + m < 2^4
        return secret * secrets.randbits(128) + 2 * r + bit, 2 * r + bit
    c, noise = fresh(1)
    depth = 0
    while noise < secret // 2:
        assert dghv_decrypt(c, secret) == 1           # guaranteed while the noise is below p/2
        f, f_noise = fresh(1)
        c, noise, depth = c * f, noise * f_noise, depth + 1
    print(f"64-bit secret: decryption is guaranteed up to depth {depth - 1}; at depth {depth} the noise "
          f"({noise.bit_length()} bits) has passed p/2 and only bootstrapping could have refreshed it.")


if __name__ == "__main__":
    lesson_two_checks()
    realistic_paillier()
    noise_growth()
    print("PASS crypto-homomorphic")
