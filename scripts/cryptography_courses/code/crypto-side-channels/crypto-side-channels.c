/*
 * crypto-side-channels companion (C11): an early-exit comparison versus a constant-time comparison.
 *
 * Educational code. The early-exit function is deliberately variable-time: it shows the leak. For real
 * code use a vetted constant-time function such as CRYPTO_memcmp (OpenSSL), sodium_memcmp (libsodium)
 * or timingsafe_bcmp (BSD libc), and verify MACs with your library's verify function.
 *
 * Build and run: cc -std=c11 -O2 -Wall -Wextra -Werror -o crypto-side-channels crypto-side-channels.c
 *                ./crypto-side-channels
 *
 * Why this program checks results and work done, never timings:
 *   - One time measurement is dominated by noise (interrupts, frequency scaling, cache state), so an
 *     assertion on timings would fail at random. Detecting a timing leak needs many measurements and a
 *     statistical test such as Welch's t-test (dudect, TVLA: |t| > 4.5).
 *   - The compiler decides the final machine code. It may turn the accumulate-and-test loop into one
 *     with an early exit, so constant-time behaviour must be checked on the generated code.
 *   - Instead, each comparison counts its loop iterations. The count is deterministic and shows the data
 *     dependence directly: early exit stops at the first difference, constant time always reads n bytes.
 */
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static size_t iterations; /* loop iterations performed by the last comparison */
static int failures;

#define CHECK(condition, message)                                   \
    do {                                                            \
        if (!(condition)) {                                         \
            printf("FAIL: %s (line %d)\n", (message), __LINE__);    \
            failures++;                                             \
        }                                                           \
    } while (0)

/* Variable time: returns at the first differing byte, so the running time reveals its position. */
static int equal_early_exit(const uint8_t *a, const uint8_t *b, size_t n) {
    iterations = 0;
    for (size_t i = 0; i < n; i++) {
        iterations++;
        if (a[i] != b[i]) {
            return 0;
        }
    }
    return 1;
}

/* Constant time with respect to the contents: reads all n bytes, ORs the XOR of every pair into one
 * accumulator and decides once. Only the public length n changes the amount of work. */
static int equal_constant_time(const uint8_t *a, const uint8_t *b, size_t n) {
    uint32_t diff = 0;
    iterations = 0;
    for (size_t i = 0; i < n; i++) {
        iterations++;
        diff |= (uint32_t)(a[i] ^ b[i]);
    }
    /* diff is 0..255; (diff - 1) >> 31 is 1 only when diff == 0, without a branch. */
    return (int)((diff - 1u) >> 31);
}

/* Returns x when bit == 1 and y when bit == 0, without branching on the secret bit. */
static uint32_t select_constant_time(uint32_t bit, uint32_t x, uint32_t y) {
    uint32_t mask = 0u - bit; /* all ones when bit == 1, all zeros when bit == 0 */
    return (x & mask) | (y & ~mask);
}

int main(void) {
    /* A 16-byte tag: the first half of the RFC 4231 test case 2 HMAC-SHA-256 output. */
    static const uint8_t tag[16] = {0x5b, 0xdc, 0xc1, 0x46, 0xbf, 0x60, 0x75, 0x4e,
                                    0x6a, 0x04, 0x24, 0x26, 0x08, 0x95, 0x75, 0xc7};
    static const size_t positions[3] = {0, 7, 15};
    size_t early[4], constant[4];

    for (size_t k = 0; k < 4; k++) {
        uint8_t guess[16];
        memcpy(guess, tag, sizeof guess);
        if (k < 3) {
            guess[positions[k]] ^= 0x01; /* differ in one bit of one byte */
        }
        int expected = (k == 3);
        CHECK(equal_early_exit(tag, guess, sizeof tag) == expected, "early-exit verdict");
        early[k] = iterations;
        CHECK(equal_constant_time(tag, guess, sizeof tag) == expected, "constant-time verdict");
        constant[k] = iterations;
        CHECK(constant[k] == sizeof tag, "constant-time reads every byte");
        CHECK(early[k] == (k < 3 ? positions[k] + 1 : sizeof tag), "early exit stops at the first difference");
    }
    CHECK(equal_constant_time(tag, tag, 0) == 1 && equal_early_exit(tag, tag, 0) == 1, "empty inputs are equal");

    static const uint8_t ones[4] = {0xff, 0xff, 0xff, 0xff}, zeros[4] = {0, 0, 0, 0};
    CHECK(equal_constant_time(ones, zeros, 4) == 0, "every byte different");
    CHECK(select_constant_time(1, 0xA5A5A5A5u, 0x5A5A5A5Au) == 0xA5A5A5A5u, "select x");
    CHECK(select_constant_time(0, 0xA5A5A5A5u, 0x5A5A5A5Au) == 0x5A5A5A5Au, "select y");

    printf("16-byte tag differing at byte 0, 7, 15, then equal: loop iterations\n");
    printf("  early exit    %2zu %2zu %2zu %2zu   (reveals where the first difference is)\n",
           early[0], early[1], early[2], early[3]);
    printf("  constant time %2zu %2zu %2zu %2zu   (same work for any contents)\n",
           constant[0], constant[1], constant[2], constant[3]);
    if (failures) {
        printf("%d check(s) failed\n", failures);
        return 1;
    }
    printf("PASS crypto-side-channels\n");
    return 0;
}
