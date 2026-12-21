/*
 * crypto-number-theory.c - the number theory behind RSA and primality testing, in portable C11.
 *
 *   cc -std=c11 -O2 -Wall -Wextra -Werror -o crypto-number-theory crypto-number-theory.c && ./crypto-number-theory
 *
 * TEACHING CODE with 64-bit integers: square-and-multiply, gcd, extended Euclid, Euler's totient,
 * the Fermat test that Carmichael numbers fool, and a Miller-Rabin test that is deterministic below
 * 2^64 with the first twelve prime bases. Real RSA needs 2048-bit or larger numbers, constant-time
 * arithmetic and a vetted library (OpenSSL, BoringSSL, pyca/cryptography); never use code like this
 * to generate real keys.
 */
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static int failures = 0;

static void expect_u64(const char *label, uint64_t got, uint64_t want) {
    if (got == want) {
        printf("ok   %s = %" PRIu64 "\n", label, got);
    } else {
        printf("FAIL %s = %" PRIu64 ", expected %" PRIu64 "\n", label, got, want);
        failures++;
    }
}

static void expect_true(const char *label, int condition) {
    printf("%s %s\n", condition ? "ok  " : "FAIL", label);
    if (!condition) failures++;
}

#ifndef __SIZEOF_INT128__
/* (a + b) mod m for a, b < m, without overflowing 64 bits. */
static uint64_t addmod(uint64_t a, uint64_t b, uint64_t m) {
    return (a >= m - b) ? a - (m - b) : a + b;
}
#endif

/* (a * b) mod m without overflow: a 128-bit product where the compiler has one, else add-and-double. */
static uint64_t mulmod(uint64_t a, uint64_t b, uint64_t m) {
#ifdef __SIZEOF_INT128__
    return (uint64_t)(((unsigned __int128)a * b) % m);
#else
    uint64_t result = 0;
    a %= m;
    while (b > 0) {
        if (b & 1u) result = addmod(result, a, m);
        a = addmod(a, a, m);
        b >>= 1;
    }
    return result;
#endif
}

/* base^exponent mod modulus, reading the exponent's bits from the left (square, then multiply on a 1 bit). */
static uint64_t modpow_traced(uint64_t base, uint64_t exponent, uint64_t modulus, int trace) {
    if (modulus == 1) return 0;
    uint64_t value = 1;
    base %= modulus;
    int top = 63;
    while (top > 0 && ((exponent >> top) & 1u) == 0) top--;
    for (int bit = top; bit >= 0; bit--) {
        uint64_t squared = mulmod(value, value, modulus);
        int one = (int)((exponent >> bit) & 1u);
        value = one ? mulmod(squared, base, modulus) : squared;
        if (trace) {
            if (one) printf("     bit 1: square -> %" PRIu64 ", multiply -> %" PRIu64 "\n", squared, value);
            else printf("     bit 0: square -> %" PRIu64 "\n", squared);
        }
    }
    return value;
}

static uint64_t modpow(uint64_t base, uint64_t exponent, uint64_t modulus) {
    return modpow_traced(base, exponent, modulus, 0);
}

static uint64_t gcd(uint64_t a, uint64_t b) {
    while (b != 0) {
        uint64_t r = a % b;
        a = b;
        b = r;
    }
    return a;
}

/* a^-1 mod m by the extended Euclidean algorithm (m < 2^62); returns 0 when gcd(a, m) != 1. */
static uint64_t modinv(uint64_t a, uint64_t m) {
    int64_t old_r = (int64_t)(a % m), r = (int64_t)m;
    int64_t old_s = 1, s = 0;
    while (r != 0) {
        int64_t q = old_r / r;
        int64_t next = old_r - q * r;
        old_r = r;
        r = next;
        next = old_s - q * s;
        old_s = s;
        s = next;
    }
    if (old_r != 1) return 0;
    int64_t sm = (int64_t)m;
    return (uint64_t)(((old_s % sm) + sm) % sm);
}

/* Trial division: writes "2^4 x 3 x 5 x 13" into out and returns Euler's totient of n. */
static uint64_t factor_and_totient(uint64_t n, char *out, size_t size) {
    uint64_t phi = n;
    size_t used = 0;
    out[0] = '\0';
    for (uint64_t d = 2; d <= n / d; d += (d == 2) ? 1 : 2) {
        unsigned exponent = 0;
        while (n % d == 0) {
            n /= d;
            exponent++;
        }
        if (exponent > 0) {
            phi = phi / d * (d - 1);
            int written = exponent > 1
                ? snprintf(out + used, size - used, "%s%" PRIu64 "^%u", used ? " x " : "", d, exponent)
                : snprintf(out + used, size - used, "%s%" PRIu64, used ? " x " : "", d);
            if (written > 0) used += (size_t)written;
            if (used >= size) used = size - 1;
        }
    }
    if (n > 1) {
        phi = phi / n * (n - 1);
        int written = snprintf(out + used, size - used, "%s%" PRIu64, used ? " x " : "", n);
        (void)written;
    }
    return phi;
}

static uint64_t totient(uint64_t n) {
    char buffer[128];
    return factor_and_totient(n, buffer, sizeof buffer);
}

/* Miller-Rabin with the first twelve primes as bases: deterministic for every n < 2^64. */
static int is_prime_u64(uint64_t n) {
    static const uint64_t bases[] = {2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37};
    const size_t count = sizeof bases / sizeof bases[0];
    if (n < 2) return 0;
    for (size_t i = 0; i < count; i++) {
        if (n % bases[i] == 0) return n == bases[i];
    }
    uint64_t d = n - 1;
    unsigned s = 0;
    while ((d & 1u) == 0) {
        d >>= 1;
        s++;
    }
    for (size_t i = 0; i < count; i++) {
        uint64_t x = modpow(bases[i], d, n);
        if (x == 1 || x == n - 1) continue;
        int witness = 1;
        for (unsigned r = 1; r < s; r++) {
            x = mulmod(x, x, n);
            if (x == n - 1) {
                witness = 0;
                break;
            }
        }
        if (witness) return 0;
    }
    return 1;
}

/* Korselt: composite, square-free, and (p - 1) | (n - 1) for every prime p dividing n. */
static int is_carmichael(uint64_t n) {
    if (n < 3 || is_prime_u64(n)) return 0;
    uint64_t m = n;
    for (uint64_t d = 2; d <= m / d; d++) {
        if (m % d == 0) {
            m /= d;
            if (m % d == 0 || (n - 1) % (d - 1) != 0) return 0;
        }
    }
    return m == 1 || (n - 1) % (m - 1) == 0;
}

int main(void) {
    char text[128];

    puts("Lesson 1: prime factorization by trial division");
    factor_and_totient(3120, text, sizeof text);
    expect_true("3120 = 2^4 x 3 x 5 x 13", strcmp(text, "2^4 x 3 x 5 x 13") == 0);
    factor_and_totient(561, text, sizeof text);
    expect_true("561 = 3 x 11 x 17", strcmp(text, "3 x 11 x 17") == 0);
    factor_and_totient(3233, text, sizeof text);
    expect_true("3233 = 53 x 61", strcmp(text, "53 x 61") == 0);

    puts("Lesson 2: Fermat's little theorem and square-and-multiply");
    expect_u64("2^12 mod 13", modpow(2, 12, 13), 1);
    expect_u64("2^14 mod 15 (15 is composite)", modpow(2, 14, 15), 4);
    puts("   7^560 mod 561, 560 = 1000110000 in binary:");
    expect_u64("7^560 mod 561 (Carmichael number passes)", modpow_traced(7, 560, 561, 1), 1);
    expect_u64("7^280 mod 561 (a square root of 1 other than +-1)", modpow(7, 280, 561), 67);
    expect_u64("gcd(66, 561)", gcd(66, 561), 33);
    expect_u64("3^560 mod 561 (base shares the factor 3)", modpow(3, 560, 561), 375);
    expect_true("Miller-Rabin rejects 561", !is_prime_u64(561));
    unsigned carmichael = 0;
    for (uint64_t n = 3; n < 10000; n += 2) carmichael += (unsigned)is_carmichael(n);
    expect_u64("Carmichael numbers below 10000", carmichael, 7);
    const uint64_t m61 = (UINT64_C(1) << 61) - 1;
    expect_u64("3^(p-1) mod p for p = 2^61 - 1", modpow(3, m61 - 1, m61), 1);
    const uint64_t p64 = UINT64_MAX - 58; /* 2^64 - 59, the largest prime below 2^64 */
    expect_u64("2^(p-1) mod p for p = 2^64 - 59 (needs overflow-free mulmod)", modpow(2, p64 - 1, p64), 1);
    expect_true("2^64 - 59 is prime and 2^64 - 57 is not", is_prime_u64(p64) && !is_prime_u64(p64 + 2));

    puts("Lessons 3 and 4: totient, Euler's theorem, inverses, toy RSA");
    expect_u64("phi(3120)", totient(3120), 768);
    expect_u64("phi(561)", totient(561), 320);
    expect_u64("phi(3233)", totient(3233), 3120);
    expect_u64("7^320 mod 561 (Euler)", modpow(7, 320, 561), 1);
    expect_u64("7^-1 mod 561 = 7^319 mod 561", modpow(7, 319, 561), 481);
    expect_u64("7^-1 mod 561 by extended Euclid", modinv(7, 561), 481);
    expect_u64("17^-1 mod 3120 by extended Euclid", modinv(17, 3120), 2753);
    expect_u64("17^767 mod 3120 (Euler)", modpow(17, 767, 3120), 2753);
    expect_u64("17^-1 mod lambda(3233) = 780", modinv(17, 780), 413);
    expect_u64("3^-1 mod 561 does not exist (0 = none)", modinv(3, 561), 0);
    expect_u64("toy RSA: 65^17 mod 3233", modpow(65, 17, 3233), 2790);
    expect_u64("toy RSA: 2790^2753 mod 3233", modpow(2790, 2753, 3233), 65);
    expect_u64("toy RSA with d = 413: 2790^413 mod 3233", modpow(2790, 413, 3233), 65);

    if (failures != 0) {
        printf("%d check(s) failed\n", failures);
        return 1;
    }
    puts("PASS crypto-number-theory");
    return 0;
}
