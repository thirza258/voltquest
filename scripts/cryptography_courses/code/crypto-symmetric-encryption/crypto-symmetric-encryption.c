/*
 * crypto-symmetric-encryption.c - companion for the VoltQuest course "Symmetric Encryption".
 *
 * EDUCATIONAL CODE, NOT FOR PRODUCTION. This is a readable AES-128 (FIPS 197) that encrypts single
 * 16-byte blocks so that you can follow SubBytes, ShiftRows, MixColumns, AddRoundKey and the key
 * expansion in C. It is NOT constant-time: the S-box lookups and the branches in xtime() depend on
 * secret data, so cache and timing side channels can leak the key. It has no mode of operation and no
 * authentication. Real programs call a vetted library (OpenSSL, libsodium, the platform's crypto API)
 * and use AES-GCM or ChaCha20-Poly1305.
 *
 * The S-box and the round constants are computed at start-up from their definitions (inverse in
 * GF(2^8) followed by the affine map; powers of x), and the program checks itself against the
 * FIPS 197 Appendix B and Appendix C.1 examples.
 *
 *   cc -std=c11 -O2 -Wall -Wextra -Werror -o crypto-symmetric-encryption crypto-symmetric-encryption.c
 *   ./crypto-symmetric-encryption
 */
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static uint8_t sbox[256];

/* Multiply by x in GF(2^8) modulo x^8 + x^4 + x^3 + x + 1 (0x11b). */
static uint8_t xtime(uint8_t b) {
    return (uint8_t)((b << 1) ^ ((b & 0x80u) ? 0x1bu : 0x00u));
}

static uint8_t gf_mul(uint8_t a, uint8_t b) {
    uint8_t result = 0;
    while (b) {
        if (b & 1u) result ^= a;
        a = xtime(a);
        b >>= 1;
    }
    return result;
}

/* a^254 = a^-1 in GF(2^8) because the multiplicative group has 255 elements; 0 maps to 0. */
static uint8_t gf_inverse(uint8_t a) {
    uint8_t result = 1, base = a;
    for (unsigned e = 254; e; e >>= 1) {
        if (e & 1u) result = gf_mul(result, base);
        base = gf_mul(base, base);
    }
    return a ? result : 0;
}

static uint8_t rotl8(uint8_t x, unsigned shift) {
    return (uint8_t)((x << shift) | (x >> (8u - shift)));
}

/* S(a) = affine(a^-1): b XOR (b <<< 1) XOR (b <<< 2) XOR (b <<< 3) XOR (b <<< 4) XOR 0x63. */
static void build_sbox(void) {
    for (size_t i = 0; i < 256; i++) {
        uint8_t b = gf_inverse((uint8_t)i);
        sbox[i] = (uint8_t)(b ^ rotl8(b, 1) ^ rotl8(b, 2) ^ rotl8(b, 3) ^ rotl8(b, 4) ^ 0x63u);
    }
}

/* AES-128 key expansion: 44 words = 11 round keys of 16 bytes. */
static void expand_key(const uint8_t key[16], uint8_t round_keys[176]) {
    uint8_t rcon = 0x01;
    memcpy(round_keys, key, 16);
    for (size_t i = 4; i < 44; i++) {
        uint8_t t[4];
        memcpy(t, round_keys + 4 * (i - 1), 4);
        if (i % 4 == 0) { /* RotWord, SubWord, XOR Rcon */
            uint8_t first = t[0];
            t[0] = (uint8_t)(sbox[t[1]] ^ rcon);
            t[1] = sbox[t[2]];
            t[2] = sbox[t[3]];
            t[3] = sbox[first];
            rcon = xtime(rcon);
        }
        for (size_t j = 0; j < 4; j++) round_keys[4 * i + j] = (uint8_t)(round_keys[4 * (i - 4) + j] ^ t[j]);
    }
}

/* The state is 16 bytes filled column by column: state[4 * column + row]. */
static void add_round_key(uint8_t state[16], const uint8_t *round_key) {
    for (size_t i = 0; i < 16; i++) state[i] ^= round_key[i];
}

static void sub_bytes(uint8_t state[16]) {
    for (size_t i = 0; i < 16; i++) state[i] = sbox[state[i]];
}

static void shift_rows(uint8_t state[16]) { /* row r rotates left by r positions */
    uint8_t out[16];
    for (size_t column = 0; column < 4; column++)
        for (size_t row = 0; row < 4; row++) out[4 * column + row] = state[4 * ((column + row) % 4) + row];
    memcpy(state, out, 16);
}

static void mix_columns(uint8_t state[16]) { /* multiply each column by (02 03 01 01) circulant */
    for (size_t column = 0; column < 4; column++) {
        uint8_t *a = state + 4 * column;
        uint8_t a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3];
        a[0] = (uint8_t)(gf_mul(a0, 2) ^ gf_mul(a1, 3) ^ a2 ^ a3);
        a[1] = (uint8_t)(a0 ^ gf_mul(a1, 2) ^ gf_mul(a2, 3) ^ a3);
        a[2] = (uint8_t)(a0 ^ a1 ^ gf_mul(a2, 2) ^ gf_mul(a3, 3));
        a[3] = (uint8_t)(gf_mul(a0, 3) ^ a1 ^ a2 ^ gf_mul(a3, 2));
    }
}

static void aes128_encrypt_block(const uint8_t round_keys[176], const uint8_t in[16], uint8_t out[16]) {
    uint8_t state[16];
    memcpy(state, in, 16);
    add_round_key(state, round_keys);
    for (size_t round = 1; round <= 10; round++) {
        sub_bytes(state);
        shift_rows(state);
        if (round < 10) mix_columns(state); /* the final round has no MixColumns */
        add_round_key(state, round_keys + 16 * round);
    }
    memcpy(out, state, 16);
}

static int hex_value(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

static int from_hex(const char *hex, uint8_t *out, size_t length) {
    if (strlen(hex) != 2 * length) return 0;
    for (size_t i = 0; i < length; i++) {
        int high = hex_value(hex[2 * i]), low = hex_value(hex[2 * i + 1]);
        if (high < 0 || low < 0) return 0;
        out[i] = (uint8_t)(high * 16 + low);
    }
    return 1;
}

static void to_hex(const uint8_t *bytes, size_t length, char *out) {
    static const char digits[] = "0123456789abcdef";
    for (size_t i = 0; i < length; i++) {
        out[2 * i] = digits[bytes[i] >> 4];
        out[2 * i + 1] = digits[bytes[i] & 0x0f];
    }
    out[2 * length] = '\0';
}

/* Encrypts one block and compares it with the published ciphertext. Returns 1 on a match. */
static int known_answer(const char *name, const char *key_hex, const char *plaintext_hex, const char *expected_hex) {
    uint8_t key[16], plaintext[16], round_keys[176], ciphertext[16];
    char got[33];
    if (!from_hex(key_hex, key, 16) || !from_hex(plaintext_hex, plaintext, 16)) return 0;
    expand_key(key, round_keys);
    aes128_encrypt_block(round_keys, plaintext, ciphertext);
    to_hex(ciphertext, 16, got);
    int ok = strcmp(got, expected_hex) == 0;
    printf("%-22s %s %s\n", name, got, ok ? "matches" : "MISMATCH");
    return ok;
}

int main(void) {
    build_sbox();
    int ok = 1;

    /* Building blocks from FIPS 197: S-box entries and the multiplication example {57} * {83} = {c1}. */
    ok &= sbox[0x00] == 0x63 && sbox[0x53] == 0xed;
    ok &= gf_mul(0x57, 0x83) == 0xc1 && gf_mul(0x57, 0x13) == 0xfe;
    printf("S(00) = %02x, S(53) = %02x, {57} * {83} = {%02x}\n", sbox[0x00], sbox[0x53], gf_mul(0x57, 0x83));

    /* Appendix B key schedule: round key 1 and round key 10. */
    uint8_t key[16], round_keys[176];
    char hex[33];
    ok &= from_hex("2b7e151628aed2a6abf7158809cf4f3c", key, 16);
    expand_key(key, round_keys);
    to_hex(round_keys + 16, 16, hex);
    ok &= strcmp(hex, "a0fafe1788542cb123a339392a6c7605") == 0;
    printf("round key 1            %s\n", hex);
    to_hex(round_keys + 160, 16, hex);
    ok &= strcmp(hex, "d014f9a8c9ee2589e13f0cc8b6630ca6") == 0;
    printf("round key 10           %s\n", hex);

    ok &= known_answer("FIPS 197 Appendix B", "2b7e151628aed2a6abf7158809cf4f3c",
                       "3243f6a8885a308d313198a2e0370734", "3925841d02dc09fbdc118597196a0b32");
    ok &= known_answer("FIPS 197 Appendix C.1", "000102030405060708090a0b0c0d0e0f",
                       "00112233445566778899aabbccddeeff", "69c4e0d86a7b0430d8cdb78070b4c55a");

    if (!ok) {
        printf("FAIL crypto-symmetric-encryption\n");
        return 1;
    }
    printf("Educational AES only: not constant-time, no mode, no authentication.\n");
    printf("PASS crypto-symmetric-encryption\n");
    return 0;
}
