"""crypto-side-channels companion: constant-time verification in practice, plus two leakage models.

Part 1 is production practice: verify MAC tags with constant-time functions (hmac.compare_digest,
pyca's HMAC.verify and constant_time.bytes_eq), checked against RFC 4231 test case 2.

Parts 2 and 3 are MODELS with synthetic, seeded data (labelled "model" in the course): a timing model of an
early-exit comparison, measured with Welch's t-test (TVLA threshold |t| > 4.5), and correlation power
analysis (CPA) on simulated Hamming-weight leakage of the first-round AES S-box output. No real device or
timing is measured, and nothing here asserts a timing: real timings are noisy and need statistics over
many runs.

Requires Python 3.11+ and cryptography >= 50. No network access, no files written.
"""

import hashlib
import hmac
import math
import random
import statistics

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import constant_time, hashes
from cryptography.hazmat.primitives import hmac as crypto_hmac

TVLA_THRESHOLD = 4.5

# RFC 4231 test case 2
RFC4231_KEY = b"Jefe"
RFC4231_DATA = b"what do ya want for nothing?"
RFC4231_TAG = bytes.fromhex("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843")


def verify_tag_stdlib(key: bytes, message: bytes, tag: bytes) -> bool:
    expected = hmac.new(key, message, hashlib.sha256).digest()
    return hmac.compare_digest(expected, tag)  # constant time for equal-length inputs


def verify_tag_pyca(key: bytes, message: bytes, tag: bytes) -> bool:
    mac = crypto_hmac.HMAC(key, hashes.SHA256())
    mac.update(message)
    try:
        mac.verify(tag)  # compares in constant time and raises on mismatch
        return True
    except InvalidSignature:
        return False


def part1_tag_verification() -> None:
    forged = bytearray(RFC4231_TAG)
    forged[-1] ^= 0x01
    assert verify_tag_stdlib(RFC4231_KEY, RFC4231_DATA, RFC4231_TAG)
    assert verify_tag_pyca(RFC4231_KEY, RFC4231_DATA, RFC4231_TAG)
    assert not verify_tag_stdlib(RFC4231_KEY, RFC4231_DATA, bytes(forged))
    assert not verify_tag_pyca(RFC4231_KEY, RFC4231_DATA, bytes(forged))
    assert constant_time.bytes_eq(RFC4231_TAG, RFC4231_TAG)
    print("RFC 4231 test case 2 tag verified with hmac.compare_digest and HMAC.verify; a forged tag is rejected")


def welch_t(a: list[float], b: list[float]) -> float:
    """Welch's t statistic with sample variances (n - 1)."""
    standard_error = math.sqrt(statistics.variance(a) / len(a) + statistics.variance(b) / len(b))
    return (statistics.fmean(a) - statistics.fmean(b)) / standard_error


class Noise:
    """Seeded Gaussian noise (Box-Muller over random.random, which is stable across Python versions)."""

    def __init__(self, seed: int, sigma: float) -> None:
        self.rng = random.Random(seed)
        self.sigma = sigma

    def __call__(self) -> float:
        u1 = 1.0 - self.rng.random()
        u2 = self.rng.random()
        return self.sigma * math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)


def check_early_exit(secret: bytes, guess: bytes) -> tuple[bool, int]:
    """Returns (accepted, bytes compared) for an early-exit comparison."""
    for index, (x, y) in enumerate(zip(secret, guess)):
        if x != y:
            return False, index + 1
    return True, len(secret)


def check_constant_time(secret: bytes, guess: bytes) -> tuple[bool, int]:
    """Returns (accepted, bytes compared) for a constant-time comparison: always every byte."""
    return hmac.compare_digest(secret, guess), len(secret)


def timing_model(secret: bytes, check, noise: Noise, samples: int) -> tuple[bytes, float]:
    """Recover the secret byte by byte from mean times: 40 ns + 6 ns per byte compared + noise (a model).

    The last byte changes no timing (every guess compares all bytes), so the attacker tries the 256 values
    and keeps the one the server accepts. Returns the recovered bytes and Welch's t for the first byte
    (the correct value against all other values)."""
    recovered = b""
    first_byte_t = 0.0
    for position in range(len(secret)):
        timings = {}
        accepted = None
        for value in range(256):
            guess = recovered + bytes([value]) + bytes(len(secret) - position - 1)
            ok, compared = check(secret, guess)
            if ok:
                accepted = value
            timings[value] = [40.0 + 6.0 * compared + noise() for _ in range(samples)]
        if position == 0:
            others = [t for value, times in timings.items() if value != secret[0] for t in times]
            first_byte_t = welch_t(timings[secret[0]], others)
        if position == len(secret) - 1 and accepted is not None:
            recovered += bytes([accepted])
        else:
            recovered += bytes([max(range(256), key=lambda value: statistics.fmean(timings[value]))])
    return recovered, first_byte_t


def part2_timing() -> None:
    secret = bytes.fromhex("7f3a9c")  # the lab's default secret
    found, t_early = timing_model(secret, check_early_exit, Noise(11, 2.0), samples=50)
    assert found == secret and abs(t_early) > TVLA_THRESHOLD
    _, t_constant = timing_model(secret, check_constant_time, Noise(11, 2.0), samples=50)
    assert abs(t_constant) < TVLA_THRESHOLD
    print("timing model, early exit:    recovered", found.hex(), "| first byte |t| =", round(abs(t_early), 1), "> 4.5")
    print("timing model, constant time: no byte stands out | first byte |t| =", round(abs(t_constant), 2), "< 4.5")


def aes_sbox() -> list[int]:
    """The AES S-box (FIPS 197 Section 5.1.1): multiplicative inverse in GF(2^8), then the affine map."""
    def multiply(a: int, b: int) -> int:
        product = 0
        while b:
            if b & 1:
                product ^= a
            a = ((a << 1) ^ 0x11B) if a & 0x80 else a << 1
            b >>= 1
        return product

    inverse = [0] * 256
    for a in range(1, 256):
        inverse[a] = next(b for b in range(1, 256) if multiply(a, b) == 1)
    box = []
    for x in range(256):
        b = inverse[x]
        rotations = [((b << r) | (b >> (8 - r))) & 0xFF for r in range(1, 5)]
        box.append(b ^ rotations[0] ^ rotations[1] ^ rotations[2] ^ rotations[3] ^ 0x63)
    return box


def pearson(x: list[float], y: list[float]) -> float:
    mean_x, mean_y = statistics.fmean(x), statistics.fmean(y)
    numerator = sum((a - mean_x) * (b - mean_y) for a, b in zip(x, y))
    denominator = math.sqrt(sum((a - mean_x) ** 2 for a in x) * sum((b - mean_y) ** 2 for b in y))
    return numerator / denominator if denominator else 0.0


def part3_cpa() -> None:
    sbox = aes_sbox()
    assert sbox[0x00] == 0x63 and sbox[0x53] == 0xED  # FIPS 197 values
    key_byte = 0x2B  # the lab's default key byte
    rng = random.Random(11)
    noise = Noise(12, 1.0)
    plaintexts = [rng.randrange(256) for _ in range(400)]
    power = [bin(sbox[p ^ key_byte]).count("1") + noise() for p in plaintexts]  # Hamming-weight model
    scores = sorted(((abs(pearson([bin(sbox[p ^ guess]).count("1") for p in plaintexts], power)), guess)
                     for guess in range(256)), reverse=True)
    (best_rho, best_guess), (second_rho, second_guess) = scores[0], scores[1]
    assert best_guess == key_byte and best_rho > second_rho + 0.2
    print("CPA model, 400 traces: best guess 0x%02x (|rho| = %.2f), next 0x%02x (|rho| = %.2f)"
          % (best_guess, best_rho, second_guess, second_rho))


def main() -> None:
    part1_tag_verification()
    part2_timing()
    part3_cpa()
    print("PASS crypto-side-channels")


if __name__ == "__main__":
    main()
