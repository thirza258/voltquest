"""Cryptography Engineering Academy, advanced level, courses 21-24 (docs/CRYPTOGRAPHY.md §5).

21 crypto-tls                      Authenticated Network Protocols and TLS
22 crypto-side-channels            Side-Channel Security
23 crypto-implementation-security  Secure Cryptographic Implementation
24 crypto-advanced-capstone        Advanced Cryptography Capstone

Every hex value below was computed with Python (hashlib, hmac, pyca/cryptography) or Node and checked
against the published vectors it quotes (RFC 8448, RFC 4231, RFC 5869, RFC 7914).
"""


def block(*lines):
    """A monospace example: one string per line."""
    return "\n".join(lines)


def question(qid, lesson_id, prompt, options, answer, explanation):
    return {
        "id": qid,
        "prompt": prompt,
        "options": [{"id": letter, "text": text} for letter, text in zip("abcd", options)],
        "answerId": answer,
        "explanation": explanation,
        "lessonId": lesson_id,
    }


# ---------------------------------------------------------------------------------------------------
# 21 Authenticated Network Protocols and TLS
# ---------------------------------------------------------------------------------------------------

TLS = "crypto-tls"

TLS_COURSE = {
    "id": TLS,
    "version": 1,
    "order": 21,
    "level": "advanced",
    "category": "protocols",
    "title": "Authenticated Network Protocols and TLS",
    "summary": (
        "How TLS 1.3 (RFC 9846) authenticates servers and protects traffic: the 1-RTT handshake, certificate "
        "path validation, the HKDF key schedule checked against RFC 8448, forward secrecy, resumption and the "
        "replay risk of 0-RTT data."
    ),
    "difficulty": "Advanced",
    "minutes": 110,
    "prerequisites": ["crypto-digital-signatures", "crypto-protocols"],
    "objectives": [
        "Trace a TLS 1.3 1-RTT handshake and state what each message authenticates",
        "Validate a certificate chain: signatures, validity, constraints, host name, revocation and Certificate Transparency",
        "Derive TLS 1.3 handshake secrets, traffic keys and IVs with HKDF-Expand-Label and check them against RFC 8448",
        "Explain forward secrecy, the PSK resumption modes and the replay risk of 0-RTT early data",
        "Review a server configuration and name each missing or incorrect security property",
    ],
    "lessons": [
        {
            "id": TLS + "-1",
            "title": "TLS 1.3 architecture and the 1-RTT handshake",
            "paragraphs": [
                "Transport Layer Security (TLS) turns a reliable byte stream, usually TCP, into a secure channel. "
                "TLS 1.3 is now specified by RFC 9846 (July 2026). It obsoletes RFC 8446 but keeps the version number "
                "and the wire format, so implementations of either document interoperate. TLS has two main layers. "
                "The handshake protocol authenticates the server (and optionally the client) and establishes shared "
                "secrets. The record protocol cuts application data into records and protects each record with an "
                "AEAD cipher such as AES-128-GCM or ChaCha20-Poly1305, using keys derived from the handshake. A small "
                "alert protocol reports errors and the end of a connection. The goals are server authentication, "
                "confidentiality and integrity of the data, and resistance to downgrade: an attacker must not be able "
                "to push the peers to weaker options than both of them support.",
                "A full handshake takes one round trip (1-RTT). The client sends ClientHello: a 32-byte random value, "
                "its cipher suites, the supported_versions extension (TLS 1.3 is 0x0304), its signature algorithms, "
                "the server name (SNI) and a key_share with a fresh ephemeral X25519 public key. The server replies "
                "with ServerHello: its own random value, the chosen cipher suite and its own key share. Both sides can "
                "now compute the shared secret, and every later handshake message is encrypted. The server sends "
                "EncryptedExtensions, Certificate (its certificate chain), CertificateVerify (a signature over the "
                "transcript hash, made with the certificate's private key) and Finished (an HMAC over the transcript). "
                "The client checks all of them, answers with its own Finished and can then send application data.",
                "The two Hello messages travel in clear and are not authenticated when they arrive. Their integrity is "
                "confirmed later, because CertificateVerify and Finished both cover a hash of the whole transcript. "
                "CertificateVerify proves that the server holds the private key of the certificate in this handshake: "
                "the signed transcript contains both random values and both key shares, so an old signature cannot be "
                "replayed. Finished proves that both sides derived the same handshake keys and saw identical messages, "
                "which detects tampering such as a cipher suite list with its strongest entries removed. RFC 9846 also "
                "tightens the rules: TLS 1.0 and 1.1 must not be negotiated, and a key share must not be reused across "
                "connections.",
            ],
            "example": block(
                "RFC 8448 Section 3, Simple 1-RTT Handshake (message sizes in bytes)",
                "C -> S  ClientHello            196  random, suites 1301 1303 1302, key_share x25519, SNI \"server\"",
                "S -> C  ServerHello             90  random, suite 1301 = TLS_AES_128_GCM_SHA256, key_share x25519",
                "        ---- everything below is encrypted with handshake traffic keys ----",
                "S -> C  {EncryptedExtensions}   40",
                "S -> C  {Certificate}          445  one RSA test certificate, CN \"rsa\"",
                "S -> C  {CertificateVerify}    136  rsa_pss_rsae_sha256 (0804) over the transcript hash",
                "S -> C  {Finished}              36  HMAC-SHA-256 over the transcript",
                "C -> S  {Finished}              36  HMAC-SHA-256 over the transcript",
                "C <> S  [application data]          protected with application traffic keys",
            ),
            "pitfall": (
                "Treating a received certificate as proof of identity. A certificate is public and anyone can resend "
                "it; identity is proven only when the chain and host name are valid and CertificateVerify and "
                "Finished verify."
            ),
            "question": question(
                TLS + "-1-q", TLS + "-1",
                "Which TLS 1.3 message proves that the server holds the private key of its certificate in this "
                "particular handshake?",
                [
                    "ServerHello, because it carries the server's key share",
                    "Certificate, because a certificate authority signed it",
                    "CertificateVerify, a signature over the transcript hash",
                    "EncryptedExtensions, because it is already encrypted",
                ],
                "c",
                "CertificateVerify is a signature made with the certificate's private key over the transcript hash, "
                "which includes both random values and both key shares. The Certificate message is public and can be "
                "copied, and ServerHello and EncryptedExtensions carry no signature.",
            ),
        },
        {
            "id": TLS + "-2",
            "title": "Certificate chains and the web PKI",
            "paragraphs": [
                "A server certificate (X.509, profiled in RFC 5280) binds a public key to names, and a certificate "
                "authority (CA) signs that binding. The server sends its leaf certificate and the intermediate CA "
                "certificates; the client builds a path from the leaf to a trust anchor in its own root store. Path "
                "validation (RFC 5280 Section 6) checks every link: each signature verifies with the issuer's public "
                "key, the current time lies between notBefore and notAfter, every issuer has basicConstraints cA=TRUE "
                "and the keyCertSign key usage, path length and name constraints hold, and the leaf allows serverAuth "
                "in extendedKeyUsage. A server that omits its intermediate breaks clients that cannot fetch it, and a "
                "chain that ends at a root the client does not trust fails.",
                "Path validation shows that the certificate is genuine, not that it belongs to the host you wanted. "
                "The client must also compare its reference identity, the DNS name it connected to, with the dNSName "
                "entries of subjectAltName (RFC 9525); the subject Common Name is not used. A wildcard replaces exactly "
                "one complete leftmost label: *.cdn.example.net matches img.cdn.example.net but neither "
                "cdn.example.net nor a.b.cdn.example.net. Skipping the name check lets an attacker on the path present "
                "a valid certificate for one of the attacker's own domains. Disabling verification altogether, with a "
                "flag such as verify=False, is worse: any certificate, even a self-signed one, is accepted.",
                "A CA revokes a certificate early when its key leaks or it was issued by mistake. Revocation is "
                "published in signed certificate revocation lists (CRLs) or answered by OCSP, whose response the "
                "server can staple into the handshake. A client that soft-fails when a revocation source is "
                "unreachable lets an attacker who blocks that source through, so the web relies more and more on short "
                "lifetimes: CA/Browser Forum ballot SC-081v3 cuts the maximum lifetime of public TLS certificates in "
                "steps from 398 days to 47 days between March 2026 and March 2029. Certificate Transparency (RFC 6962) "
                "adds public, append-only Merkle-tree logs. A CA submits each certificate and embeds the logs' Signed "
                "Certificate Timestamps (SCTs); clients require SCTs, and domain owners monitor the logs for "
                "certificates they never requested.",
            ],
            "example": block(
                "files.example.net presents its chain; the client checks it on 2026-12-20",
                "[0] leaf  SAN DNS:files.example.net, DNS:*.cdn.example.net   EKU serverAuth",
                "          issuer Example Issuing CA 2   valid 2026-11-02 to 2027-05-21 (200 days)",
                "          SCTs from 2 independent logs",
                "[1] CA    Example Issuing CA 2   basicConstraints CA:TRUE, pathlen:0   keyUsage keyCertSign",
                "[2] root  Example Root R1        trust anchor from the client's own root store",
                "",
                "signature [0] by [1] ok   signature [1] by [2] ok   validity ok   constraints ok",
                "files.example.net    vs DNS:files.example.net   match",
                "img.cdn.example.net  vs DNS:*.cdn.example.net   match (one label)",
                "a.b.cdn.example.net  vs DNS:*.cdn.example.net   no match (two labels)",
                "cdn.example.net      vs DNS:*.cdn.example.net   no match (no label)",
                "CRL of Example Issuing CA 2: serial not listed   ok",
            ),
            "pitfall": (
                "Validating the chain but not the host name. A valid certificate for another domain is still valid; "
                "it just does not prove that you reached the server you meant."
            ),
            "question": question(
                TLS + "-2-q", TLS + "-2",
                "A certificate's only subjectAltName entry is DNS:*.cdn.example.net. Which host name does it cover?",
                [
                    "cdn.example.net",
                    "img.cdn.example.net",
                    "a.b.cdn.example.net",
                    "example.net",
                ],
                "b",
                "A wildcard stands for exactly one complete leftmost label (RFC 9525). img.cdn.example.net puts one "
                "label in place of the *, cdn.example.net has no label there and a.b.cdn.example.net has two.",
            ),
        },
        {
            "id": TLS + "-3",
            "title": "TLS 1.3 key establishment and the key schedule",
            "paragraphs": [
                "In a full handshake both sides generate a fresh X25519 key pair for this connection only. Each "
                "computes the same 32-byte shared secret from its own private key and the peer's public share, but "
                "TLS never uses that value as a key. It feeds a key schedule built from HKDF (RFC 5869). "
                "HKDF-Extract(salt, IKM) concentrates the input keying material into a pseudorandom key. "
                "HKDF-Expand-Label(Secret, Label, Context, Length) then derives labelled outputs: its info parameter, "
                "HkdfLabel, holds the output length, the label prefixed with \"tls13 \" and a context, usually a "
                "transcript hash. Derive-Secret(Secret, Label, Messages) is HKDF-Expand-Label with the hash of the "
                "given handshake messages as the context.",
                "The schedule runs in three stages. Early Secret = HKDF-Extract(0, PSK), with zeros when there is no "
                "PSK. Derive-Secret(Early Secret, \"derived\", \"\") becomes the salt of Handshake Secret = "
                "HKDF-Extract(salt, shared secret), and the client and server handshake traffic secrets are "
                "Derive-Secret(Handshake Secret, \"c hs traffic\" or \"s hs traffic\", ClientHello...ServerHello). A "
                "second \"derived\" step leads to the Main Secret, which yields the application traffic secrets over "
                "the transcript up to the server Finished. Each traffic secret gives a key = "
                "HKDF-Expand-Label(secret, \"key\", \"\", 16) and an iv = HKDF-Expand-Label(secret, \"iv\", \"\", 12); "
                "each record's nonce is the iv XOR its sequence number. RFC 9846 renamed the master secret to the main "
                "secret, but the labels still contain \"master\", so RFC 8448's values remain valid.",
                "Binding secrets to the transcript defeats tampering: if an attacker changes a key share or the cipher "
                "suite list, the two sides hash different transcripts, derive different keys and the Finished check "
                "fails. Distinct labels give key separation, so client and server keys differ and handshake keys never "
                "protect application data. Post-quantum protection fits into the same schedule. RFC 10024 (August "
                "2026) defines the hybrid group X25519MLKEM768 (codepoint 0x11EC). The client's key share is 1216 "
                "bytes (a 1184-byte ML-KEM-768 encapsulation key plus 32 bytes of X25519), the server's is 1120 bytes "
                "(a 1088-byte ciphertext plus 32), and the 64-byte shared secret is the ML-KEM secret followed by the "
                "X25519 secret. The result stays secret while either component is unbroken, so traffic recorded today "
                "resists a future quantum computer as long as ML-KEM holds.",
            ],
            "example": block(
                "RFC 8448 Section 3 (TLS_AES_128_GCM_SHA256, X25519, no PSK)",
                "Early Secret     = HKDF-Extract(0, 0)",
                "                 = 33ad0a1c607ec03b09e6cd9893680ce210adf300aa1f2660e1b22e10f170f92a",
                "derived          = Derive-Secret(Early Secret, \"derived\", \"\")",
                "                 = 6f2615a108c702c5678f54fc9dbab69716c076189c48250cebeac3576c3611ba",
                "X25519 shared    = 8bd4054fb55b9d63fdfbacf9f04b9f0d35e6d63f537563efd46272900f89492d",
                "Handshake Secret = HKDF-Extract(derived, X25519 shared)",
                "                 = 1dc826e93606aa6fdc0aadc12f741b01046aa6b99f691ed221a9f0ca043fbeac",
                "H(ClientHello || ServerHello)",
                "                 = 860c06edc07858ee8e78f0e7428c58edd6b43f2ca3e6e95f02ed063cf0e1cad8",
                "c hs traffic     = b3eddb126e067f35a780b3abf45e2d8f3b1a950738f52e9600746a0e27a55a21",
                "s hs traffic     = b67b7d690cc16c4e75e54213cb2d37b4e9c912bcded9105d42befd59d391ad38",
                "server hs key    = HKDF-Expand-Label(s hs traffic, \"key\", \"\", 16) = 3fce516009c21727d0f2e4e86ee403bc",
                "server hs iv     = HKDF-Expand-Label(s hs traffic, \"iv\", \"\", 12)  = 5d313eb2671276ee13000b30",
            ),
            "pitfall": (
                "Using the raw X25519 output, or one hash of it, as the AES key for both directions. Without labels "
                "and transcript binding both directions share one key, and a tampered handshake still yields the same "
                "key."
            ),
            "question": question(
                TLS + "-3-q", TLS + "-3",
                "RFC 9846 renamed the master secret to the main secret. Why do the traffic secrets in RFC 8448 still "
                "match an RFC 9846 implementation?",
                [
                    "RFC 8448 was republished in July 2026 with values for the renamed main secret",
                    "TLS 1.3 derives its keys with HKDF-Extract only, so labels never affect the output",
                    "The main secret no longer feeds the application traffic secrets, so nothing changed",
                    "Only the name changed: the derivation and its labels, which still say \"master\", are the same",
                ],
                "d",
                "RFC 9846 is backward compatible. It renamed the value in the text but kept the HKDF labels such as "
                "\"exp master\" and \"res master\" and the whole derivation, so every secret and key in the RFC 8448 "
                "traces is unchanged.",
            ),
            "checks": [
                {"fn": "hash.hkdfSha256",
                 "args": ["0000000000000000000000000000000000000000000000000000000000000000",
                          "0000000000000000000000000000000000000000000000000000000000000000",
                          "00200d746c733133206465726976656420e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
                          32],
                 "expect": "6f2615a108c702c5678f54fc9dbab69716c076189c48250cebeac3576c3611ba"},
                {"fn": "hash.hkdfSha256",
                 "args": ["8bd4054fb55b9d63fdfbacf9f04b9f0d35e6d63f537563efd46272900f89492d",
                          "6f2615a108c702c5678f54fc9dbab69716c076189c48250cebeac3576c3611ba",
                          "002012746c7331332063206873207472616666696320860c06edc07858ee8e78f0e7428c58edd6b43f2ca3e6e95f02ed063cf0e1cad8",
                          32],
                 "expect": "b3eddb126e067f35a780b3abf45e2d8f3b1a950738f52e9600746a0e27a55a21"},
                {"fn": "hash.hkdfSha256",
                 "args": ["8bd4054fb55b9d63fdfbacf9f04b9f0d35e6d63f537563efd46272900f89492d",
                          "6f2615a108c702c5678f54fc9dbab69716c076189c48250cebeac3576c3611ba",
                          "002012746c7331332073206873207472616666696320860c06edc07858ee8e78f0e7428c58edd6b43f2ca3e6e95f02ed063cf0e1cad8",
                          32],
                 "expect": "b67b7d690cc16c4e75e54213cb2d37b4e9c912bcded9105d42befd59d391ad38"},
            ],
        },
        {
            "id": TLS + "-4",
            "title": "Forward secrecy, resumption and 0-RTT",
            "paragraphs": [
                "Forward secrecy means that stealing a long-term key later does not expose traffic recorded earlier. "
                "TLS 1.3 provides it for full handshakes because each connection uses fresh ephemeral key shares that "
                "are deleted after use; the certificate's private key only signs. The static RSA key transport suites "
                "of TLS 1.2 (TLS_RSA_WITH_...) lacked this property: anyone who recorded the traffic and later "
                "obtained the server's RSA key could decrypt every session. TLS 1.3 has no static RSA or static "
                "Diffie-Hellman key exchange. Forward secrecy also depends on deleting secrets: RFC 9846 says a secret "
                "should be erased once its derived values exist, and a KeyUpdate replaces an application traffic "
                "secret with HKDF-Expand-Label(secret, \"traffic upd\", \"\", Hash.length).",
                "After a handshake the server may send NewSessionTicket messages. Both sides derive a pre-shared key "
                "(PSK) with HKDF-Expand-Label(resumption_secret, \"resumption\", ticket_nonce, Hash.length), and the "
                "client can offer it in a later ClientHello. In mode psk_ke the PSK alone sets up the keys: fast, but "
                "without forward secrecy, because anyone who learns the PSK, for example by stealing the server's "
                "ticket encryption key, can decrypt the resumed connection. In mode psk_dhe_ke the peers add a fresh "
                "key exchange, which restores forward secrecy. Servers should prefer psk_dhe_ke, rotate their ticket "
                "encryption keys often and destroy the old ones.",
                "With a PSK the client may also send 0-RTT early data in its first flight, protected with "
                "client_early_traffic_secret, which depends only on the PSK and the ClientHello. That data has two "
                "weaker properties: no forward secrecy and no replay protection between connections, because an "
                "attacker can copy the first flight and send it again. RFC 9846 Section 8 requires that a server "
                "instance accept the early data of a given handshake at most once, using single-use tickets, a record "
                "of recent ClientHellos or freshness checks. Replays across several server instances and replays "
                "caused by client retries remain possible, so applications must only send idempotent requests as "
                "early data; HTTP servers can answer 425 Too Early (RFC 8470).",
            ],
            "example": block(
                "RFC 8448 Section 3: resumption PSK for ticket_nonce 0000",
                "resumption_secret = Derive-Secret(Main Secret, \"res master\", ClientHello...client Finished)",
                "                  = 7df235f2031d2a051287d02b0241b0bfdaf86cc856231f2d5aba46c434ec196c",
                "PSK               = HKDF-Expand-Label(resumption_secret, \"resumption\", 0000, 32)",
                "                  = 4ecd0eb6ec3b4d87f5d6028f922ca4c5851a277fd41311c9e62d2c9492e1c4f3",
                "",
                "0-RTT replay against a fictional shop with two server instances",
                "t = 0.0 s  client   -> instance A  ClientHello + early data \"POST /orders qty=1\"  accepted",
                "t = 0.4 s  attacker -> instance B  the same bytes                               accepted again",
                "fixes: keep POST out of early data, share anti-replay state, answer 425 Too Early",
            ),
            "pitfall": (
                "Enabling 0-RTT for every request. A replayed early-data POST runs twice, and TLS alone does not stop "
                "replays across server instances or replays caused by client retries."
            ),
            "question": question(
                TLS + "-4-q", TLS + "-4",
                "Which resumption setting keeps forward secrecy for the data of the resumed connection?",
                [
                    "psk_dhe_ke, which adds a fresh key exchange to the PSK",
                    "psk_ke with a ticket lifetime of seven full days",
                    "psk_ke with strictly single-use session tickets",
                    "0-RTT early data sent under the resumption PSK",
                ],
                "a",
                "In psk_dhe_ke the keys also depend on a fresh (EC)DHE exchange, so a stolen PSK or ticket key does "
                "not reveal the traffic. psk_ke and 0-RTT depend on the PSK alone; single-use tickets stop replays "
                "but not decryption.",
            ),
        },
    ],
    "formulas": [
        {
            "title": "HKDF-Expand-Label (RFC 9846 Section 7.1)",
            "equation": "HKDF-Expand-Label(S, L, C, n) = HKDF-Expand(S, uint16(n) ‖ uint8(6 + |L|) ‖ \"tls13 \" ‖ L ‖ uint8(|C|) ‖ C, n)",
            "symbols": "S: a secret; L: the ASCII label; C: the context, often a transcript hash; n: the output length in bytes; |x|: length of x in bytes",
            "assumptions": "The hash is the cipher suite's hash (SHA-256 for TLS_AES_128_GCM_SHA256); labels carry no trailing zero byte; n ≤ 255 · Hash.length.",
            "example": "Label \"key\", empty context, n = 16: HkdfLabel = 001009746c733133206b657900 (13 bytes). With RFC 8448's server handshake traffic secret b67b7d69…ad38 the output is 3fce516009c21727d0f2e4e86ee403bc.",
        },
        {
            "title": "Derive-Secret",
            "equation": "Derive-Secret(S, L, M) = HKDF-Expand-Label(S, L, Transcript-Hash(M), Hash.length)",
            "symbols": "S: a secret of the schedule; L: a label such as \"s hs traffic\"; M: the concatenated handshake messages",
            "assumptions": "Transcript-Hash covers whole handshake messages (type and length included) but not record headers.",
            "example": "S = Handshake Secret 1dc826e9…beac, L = \"s hs traffic\", Transcript-Hash(ClientHello ‖ ServerHello) = 860c06ed…cad8 gives b67b7d690cc16c4e75e54213cb2d37b4e9c912bcded9105d42befd59d391ad38.",
        },
        {
            "title": "Per-record nonce",
            "equation": "nonce = iv ⊕ (sequence number as a 64-bit integer, left-padded with zeros to the iv length)",
            "symbols": "iv: the write iv from HKDF-Expand-Label(secret, \"iv\", \"\", 12); sequence number: 0 for the first record under each key",
            "assumptions": "Each traffic key has its own sequence counter, which must never wrap; a KeyUpdate resets it with a new key.",
            "example": "RFC 8448: server application iv = cf782b88dd83549aadf1e984. The NewSessionTicket used sequence 0, so the first application record (sequence 1) uses nonce cf782b88dd83549aadf1e985.",
        },
    ],
    "lab": {
        "tool": "tls",
        "preset": {"panel": "key-schedule"},
        "title": "TLS 1.3 handshake and key schedule",
        "brief": (
            "Recompute the TLS 1.3 key schedule of RFC 8448's Simple 1-RTT Handshake, follow the handshake message "
            "by message, remove a message to see which guarantee breaks, and review fictional server configurations."
        ),
    },
    "steps": [
        "Press **Run** on the **Key schedule** tab. Compare the Early Secret, Handshake Secret and Main Secret with RFC 8448 Section 3, which calls the last one the master secret.",
        "Press **Step** to walk down the schedule. For each Derive-Secret note the label and the context: the handshake traffic secrets use the hash of ClientHello and ServerHello, the application traffic secrets the hash up to the server Finished.",
        "Open the **Handshake** tab, leave **Remove a message** at none and press **Run**. Read what each message authenticates, then press **Explain** and read what CertificateVerify and Finished protect.",
        "Set **Remove a message** to certificate-verify, then finished, then key-share, and press **Run** each time. Write down which check fails and which attack the missing message would let through.",
        "Open **Configuration review** with the modern **Server configuration**, press **Run** and then **Compare** to pin it. Choose the legacy and then the misconfigured **Server configuration** and press **Run** each time to set its findings beside the modern ones.",
    ],
    "expected": (
        "The **Key schedule** tab reproduces RFC 8448 Section 3: Early Secret "
        "33ad0a1c607ec03b09e6cd9893680ce210adf300aa1f2660e1b22e10f170f92a, Handshake Secret "
        "1dc826e93606aa6fdc0aadc12f741b01046aa6b99f691ed221a9f0ca043fbeac and Main (master) Secret "
        "18df06843d13a08bf2a449844c5f8a478001bc4d4c627984d5a41da8d0402919, followed by the client and server "
        "handshake and application traffic secrets."
    ),
    "challenge": {
        "task": (
            "Example Freight, a fictional company, runs api.freight.example with this configuration: protocols TLS "
            "1.0, TLS 1.2 and TLS 1.3; TLS 1.2 suites TLS_RSA_WITH_AES_128_CBC_SHA and "
            "TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256; the server sends only its leaf certificate, whose single "
            "subjectAltName is DNS:www.freight.example, and the same RSA key serves three other services; 0-RTT is "
            "enabled on every route, including POST /payments; session tickets are encrypted with one key created in "
            "2024 and never rotated, and resumption uses psk_ke only; the internal billing client connects with "
            "certificate verification disabled. Write a review that names each missing or incorrect security "
            "property, the attack it allows and the fix."
        ),
        "acceptance": [
            "TLS 1.0 is flagged as forbidden by RFC 9846, and TLS_RSA_WITH_AES_128_CBC_SHA as lacking forward secrecy (static RSA key transport); the fix keeps TLS 1.3 and ECDHE AEAD suites for TLS 1.2.",
            "The missing intermediate certificate (broken path validation) and the name mismatch (DNS:www.freight.example does not cover api.freight.example) are both identified, with the corrected chain and SAN.",
            "0-RTT on POST /payments is identified as a replay risk; early data is limited to idempotent requests, with single-use tickets or ClientHello recording and 425 Too Early.",
            "The never-rotated ticket key combined with psk_ke is explained as a loss of forward secrecy for resumed sessions; the fix rotates and destroys ticket keys and uses psk_dhe_ke.",
            "Disabled verification in the billing client is shown to allow server impersonation by any active attacker; the fix verifies against a pinned internal CA with host name checks.",
            "Reusing one RSA key across four services is named as a blast-radius problem, with a separate key per service.",
        ],
    },
    "practice": [
        question(
            TLS + "-p1", TLS + "-3",
            "HKDF-Expand-Label for the server's handshake key uses the 13-byte HkdfLabel "
            "00 10 09 74 6c 73 31 33 20 6b 65 79 00. What does it encode?",
            [
                "Output length 16, the 9-byte label \"tls13 key\" and an empty context",
                "Output length 9, the label \"tls13 key\" and a context of one zero byte",
                "Output length 16, the label \"key\" and the context \"tls13\"",
                "Output length 13, the label \"tls13\" and the context \"key\"",
            ],
            "a",
            "00 10 is the 2-byte output length 16; 09 is the length of \"tls13 key\", whose 9 bytes follow; the final "
            "00 is the length of an empty context.",
        ),
        question(
            TLS + "-p2", TLS + "-2",
            "What do Signed Certificate Timestamps (SCTs) in a server certificate give the client?",
            [
                "Proof that the server holds the private key that matches the certificate",
                "Evidence that the certificate was submitted to public Certificate Transparency logs",
                "A replacement for checking CRLs or OCSP responses for revocation",
                "An encrypted copy of the intermediate certificates for offline validation",
            ],
            "b",
            "An SCT is a log's signed promise to add the certificate to a public append-only log. Monitors and domain "
            "owners watch those logs, so a certificate issued without the owner's knowledge becomes visible. SCTs do "
            "not prove key possession and do not replace revocation.",
        ),
        question(
            TLS + "-p3", TLS + "-4",
            "A shop API enables 0-RTT. Which request is suitable as early data?",
            [
                "POST /orders, which creates a new order for the client",
                "POST /login, which carries the user's password",
                "GET /catalog?page=2, which changes no server state",
                "DELETE /cart/items/7, which removes a cart item",
            ],
            "c",
            "Early data can be replayed, so it must be safe to process twice. A read-only GET is idempotent; creating "
            "orders, logging in and deleting items change state or replay credentials.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            question(
                TLS + "-e1", TLS + "-1",
                "An attacker on the path removes TLS_AES_256_GCM_SHA384 from the ClientHello's cipher suite list. "
                "How does TLS 1.3 detect this?",
                [
                    "The AEAD tag that protects the ClientHello record fails to verify",
                    "The server refuses any ClientHello that offers fewer than three suites",
                    "The X25519 function rejects the modified key share as invalid",
                    "The transcript hashes in CertificateVerify and Finished differ",
                ],
                "d",
                "The ClientHello is sent in clear without an AEAD tag. The client hashes the ClientHello it sent and the "
                "server the one it received; CertificateVerify and both Finished messages cover these transcript "
                "hashes, so the change is detected.",
            ),
            question(
                TLS + "-e2", TLS + "-3",
                "In a full handshake without a PSK, what is the input keying material (IKM) of the HKDF-Extract that "
                "produces the Handshake Secret?",
                [
                    "The public key in the server's certificate",
                    "The (EC)DHE shared secret, such as the 32-byte X25519 output",
                    "The client's 32-byte random value",
                    "The transcript hash of ClientHello and ServerHello",
                ],
                "b",
                "Handshake Secret = HKDF-Extract(salt = Derive-Secret(Early Secret, \"derived\", \"\"), IKM = shared "
                "secret). The transcript hash is the context of the later Derive-Secret steps, and the certificate key "
                "only signs.",
            ),
            question(
                TLS + "-e3", TLS + "-4",
                "An attacker records TLS 1.3 sessions that used full (EC)DHE handshakes and steals the server "
                "certificate's private key a year later. What can the attacker decrypt from the recordings?",
                [
                    "None of them: the certificate key only signed and the ephemeral secrets were deleted",
                    "Every recorded session, because the certificate key protected the key exchange",
                    "Only the sessions that used AES-GCM rather than ChaCha20-Poly1305",
                    "Only the application data sent after each server Finished",
                ],
                "a",
                "The traffic keys came from ephemeral key shares that no longer exist. The stolen key lets the attacker "
                "impersonate the server in future handshakes, but it reveals nothing about recorded ones. Static RSA "
                "key transport in TLS 1.2 did not have this property.",
            ),
            question(
                TLS + "-e4", TLS + "-2",
                "A developer silences a certificate error by disabling verification (verify=False). What does an "
                "active attacker on the path gain?",
                [
                    "Nothing, because the traffic is still encrypted",
                    "Only the ability to read the server name in the ClientHello",
                    "The ability to impersonate the server and read or change all traffic",
                    "The ability to decrypt sessions recorded before the change",
                ],
                "c",
                "Encryption to an unauthenticated peer is encryption to whoever answers. Without chain and name checks, "
                "a man in the middle completes one handshake with the client and another with the server, then relays, "
                "reads and changes the traffic.",
            ),
            question(
                TLS + "-e5", TLS + "-3",
                "In the hybrid group X25519MLKEM768 (RFC 10024), what enters the TLS 1.3 key schedule as the shared "
                "secret?",
                [
                    "The XOR of the ML-KEM secret and the X25519 secret",
                    "Only the ML-KEM secret, because X25519 is used for authentication",
                    "The X25519 secret, with the ML-KEM secret used as the HKDF salt",
                    "The 64-byte concatenation of the ML-KEM secret and the X25519 secret",
                ],
                "d",
                "RFC 10024 concatenates the two 32-byte secrets, ML-KEM first, and uses the result as the IKM of the "
                "Handshake Secret extraction. The combined secret stays safe while either component is unbroken.",
            ),
        ],
    },
    "sources": [
        {"title": "RFC 9846: The Transport Layer Security (TLS) Protocol Version 1.3", "url": "https://www.rfc-editor.org/rfc/rfc9846"},
        {"title": "RFC 8448: Example Handshake Traces for TLS 1.3", "url": "https://www.rfc-editor.org/rfc/rfc8448"},
        {"title": "RFC 5280: Internet X.509 Public Key Infrastructure Certificate and CRL Profile", "url": "https://www.rfc-editor.org/rfc/rfc5280"},
        {"title": "RFC 6962: Certificate Transparency", "url": "https://www.rfc-editor.org/rfc/rfc6962"},
        {"title": "RFC 10024: Post-Quantum Traditional (PQ/T) Hybrid Key Agreement Mechanisms for TLS 1.3", "url": "https://www.rfc-editor.org/rfc/rfc10024"},
    ],
}


# ---------------------------------------------------------------------------------------------------
# 22 Side-Channel Security
# ---------------------------------------------------------------------------------------------------

SC = "crypto-side-channels"

SIDE_CHANNEL_COURSE = {
    "id": SC,
    "version": 1,
    "order": 22,
    "level": "advanced",
    "category": "side-channels",
    "title": "Side-Channel Security",
    "summary": (
        "Correct algorithms can still leak keys through time, caches, power and electromagnetic emissions. "
        "Measure leakage with Welch's t-test, attack synthetic timing and power data, and write constant-time code."
    ),
    "difficulty": "Advanced",
    "minutes": 100,
    "prerequisites": ["crypto-symmetric-encryption"],
    "objectives": [
        "Explain how timing, cache, power and electromagnetic side channels leak secrets from correct algorithms",
        "Recover a secret from an early-exit comparison in a timing model and measure the leak with Welch's t-test",
        "Rank AES key-byte guesses with correlation power analysis under the Hamming-weight model",
        "Write and check constant-time code: no secret-dependent branches, memory indexes or variable-time instructions",
    ],
    "lessons": [
        {
            "id": SC + "-1",
            "title": "Timing side channels",
            "paragraphs": [
                "A side channel is information that leaks through how a computation runs rather than through its "
                "inputs and outputs: its duration, its cache footprint, its power draw or its electromagnetic "
                "emissions. Timing is the easiest channel to reach, often across a network. If the running time "
                "depends on secret data, an attacker who can submit inputs and measure response times learns about "
                "the secret, even though the algorithm itself is secure. Kocher showed in 1996 that the running time "
                "of modular exponentiation reveals the private exponent of RSA and Diffie-Hellman implementations. "
                "Later work extracted private keys from a TLS server across a local network and, with the Lucky "
                "Thirteen attack (2013), recovered plaintext from TLS CBC records through tiny differences in the "
                "time taken to check the MAC.",
                "The classic software example is an early-exit comparison: a loop that returns false at the first "
                "byte that differs. A server that checks a MAC tag this way leaks how many leading bytes of a guess "
                "are right. The attacker fixes a message, tries all 256 values of the first tag byte, keeps the value "
                "with the longest mean response time and moves on to the next byte. For a 16-byte tag that is at most "
                "16 × 256 = 4,096 guesses instead of 2^128. Noise slows the attack but does not stop it: averaging n "
                "measurements divides the noise of the mean by √n, so a difference of nanoseconds under microseconds "
                "of network jitter becomes visible with enough samples.",
                "To test for leakage, collect timing measurements for two classes of inputs, for example one fixed "
                "input and random inputs (the fixed-versus-random test), and compare the classes with Welch's t-test: "
                "t = (x̄₁ − x̄₂) / √(s₁²/n₁ + s₂²/n₂). The convention introduced by Goodwill and colleagues for "
                "side-channel validation (NIST Non-Invasive Attack Testing Workshop, 2011) is that |t| > 4.5 means "
                "leakage is detected; for large samples a false alarm then has a probability below 0.001 %. The "
                "verdict is one-sided: a large |t| proves a dependence on the data, while a small |t| only says that "
                "no leakage was detected with those inputs and that number of measurements.",
            ],
            "example": block(
                "Early-exit check of a 3-byte tag (the lab's default secret 7f3a9c)",
                "simple timing model: 40 ns + 6 ns per byte compared, plus noise",
                "guess 00 00 00   1 byte compared    46 ns",
                "guess 7f 00 00   2 bytes compared   52 ns   first byte confirmed",
                "guess 7f 3a 00   3 bytes compared   58 ns   second byte confirmed",
                "guess 7f 3a 9c   3 bytes compared   58 ns   accepted: the last byte shows in the answer",
                "",
                "brute force: 256^3 = 16777216 guesses    byte by byte: at most 3 × 256 = 768",
                "16-byte tag: 2^128 guesses               byte by byte: at most 16 × 256 = 4096",
            ),
            "pitfall": (
                "Assuming that network jitter hides a timing difference. Averaging n measurements reduces the noise "
                "of the mean by √n, so small differences become measurable with enough queries."
            ),
            "question": question(
                SC + "-1-q", SC + "-1",
                "A server checks a 16-byte MAC tag with an early-exit comparison. At most how many guesses does a "
                "byte-by-byte timing attack need, compared with guessing the whole tag?",
                [
                    "2^128 in both cases, because the tag is 128 bits long",
                    "16 × 256 = 4,096 instead of 2^128",
                    "256 instead of 2^64",
                    "2^64 instead of 2^128, because of the birthday bound",
                ],
                "b",
                "Each response time reveals whether the next byte is right, so the attacker solves one byte at a time: "
                "at most 256 guesses for each of 16 bytes. Guessing the whole tag needs up to 2^128 tries; the "
                "birthday bound concerns collisions, not this attack.",
            ),
        },
        {
            "id": SC + "-2",
            "title": "Cache-based leakage",
            "paragraphs": [
                "Processors keep recently used memory in caches organized in lines of 64 bytes. A load that hits the "
                "first-level cache takes a few cycles; one that misses and goes to main memory can take a hundred or "
                "more. Caches are shared: between programs on one core, between cores on one chip and sometimes "
                "between virtual machines on one host. If a program reads memory at an address that depends on a "
                "secret, for example a table lookup T[secret ⊕ input], another program on the same machine can find "
                "out which cache lines were touched. It does not need the victim's total running time at all, only "
                "the speed of its own memory accesses.",
                "Prime+Probe fills a cache set with the attacker's own data, lets the victim run, then times its own "
                "reads: a slow read means that the victim evicted that line. Flush+Reload needs memory shared with "
                "the victim, such as a page of a shared library: the attacker flushes a line, waits and reloads it, "
                "and a fast reload means that the victim used the line in between. Such attacks have recovered AES "
                "keys from table-based implementations, RSA exponent bits from square-and-multiply code and ECDSA "
                "nonce bits. Transient-execution attacks such as Spectre (2018) go further: they make the processor "
                "itself execute secret-dependent loads speculatively, which leaves traces in the cache even when the "
                "program is correct.",
                "Table-based AES shows the core problem. Fast software AES used lookup tables (T-tables) whose "
                "first-round index is the plaintext byte XOR the key byte. With 4-byte entries and 64-byte lines, one "
                "line holds 16 entries, so learning which line was used reveals the upper four bits of p ⊕ k and, "
                "because the attacker knows p, the upper four bits of k. A few observations per key byte shrink the "
                "search drastically. The fix is to remove secret-dependent addresses: hardware AES instructions "
                "(AES-NI, the ARMv8 Cryptography Extensions) keep the S-box inside the processor, and constant-time "
                "software uses bitslicing or vector permutations. Isolating tenants and disabling memory "
                "deduplication reduce the exposure but do not repair the code.",
            ],
            "example": block(
                "First-round AES T-table lookup: index = p0 ⊕ k0, 4-byte entries, 64-byte lines = 16 entries per line",
                "secret key byte  k0 = 0x2b",
                "attacker sends   p0 = 0x32",
                "index = 0x32 ⊕ 0x2b = 0x19 = 25   ->  cache line 25 div 16 = 1 (entries 16-31)",
                "attacker observes line 1:  (p0 ⊕ k0) >> 4 = 1",
                "so  k0 >> 4 = 1 ⊕ (0x32 >> 4) = 1 ⊕ 3 = 2,  that is k0 = 0x2?  (16 candidates instead of 256)",
            ),
            "pitfall": (
                "Believing that code without secret-dependent branches is safe. A secret-dependent memory index leaks "
                "through the cache even when every execution path runs the same instructions."
            ),
            "question": question(
                SC + "-2-q", SC + "-2",
                "In a first-round AES T-table lookup with 16 entries per cache line, an attacker who knows p learns "
                "which line was accessed. What does one observation reveal about the key byte?",
                [
                    "Its lowest four bits",
                    "Nothing, because AES is a secure block cipher",
                    "Its highest four bits",
                    "All eight bits",
                ],
                "c",
                "The line number is index div 16 = (p ⊕ k) >> 4. Since p is known, XORing its upper nibble with the "
                "line number gives the upper four bits of k; the lower four bits stay hidden inside the line.",
            ),
        },
        {
            "id": SC + "-3",
            "title": "Power and electromagnetic leakage",
            "paragraphs": [
                "Digital circuits built from CMOS transistors draw current mainly when bits change state, so the power "
                "consumption and the electromagnetic (EM) field of a chip depend on the data it processes. Two "
                "leakage models capture this. The Hamming-weight model says that the leakage of a value v grows with "
                "HW(v), its number of 1 bits; the Hamming-distance model counts the bits that flip when a register "
                "changes from one value to the next. An attacker with physical access records traces with an "
                "oscilloscope across a small resistor or with an EM probe near the chip. Smart cards, payment "
                "terminals, hardware security modules, IoT devices and phones are exposed, because an attacker can "
                "hold or approach them.",
                "Simple power analysis (SPA) reads the operations from a single trace, for example the squarings and "
                "multiplications of RSA. Differential power analysis (DPA), published by Kocher, Jaffe and Jun in "
                "1999, uses statistics over many traces with known inputs. For each guess k of one key byte, the "
                "attacker predicts an intermediate value such as the first-round S-box output S(p ⊕ k). Correlation "
                "power analysis (CPA) computes Pearson's correlation ρ between the predicted leakage HW(S(p ⊕ k)) and "
                "the measured power at each point in time. The correct guess predicts the real intermediate values and "
                "correlates best; wrong guesses predict unrelated values. When noise dominates, the number of traces "
                "needed grows like 1/ρ², so doubling the noise roughly quadruples the traces.",
                "Countermeasures work at three levels. Masking splits every sensitive value into random shares, for "
                "example x = x₁ ⊕ x₂, so that no single intermediate depends on the key; first-order masking defeats "
                "first-order DPA, and attacks that combine several points in time need many more traces. Hiding makes "
                "the signal weaker or harder to align: random delays, a shuffled S-box order, noise generators and "
                "balanced logic. Protocols can limit the number of operations per key, for example by rolling keys. "
                "Constant-time software does not stop power analysis, because a fixed sequence of instructions still "
                "draws data-dependent current. Validation labs apply the Welch t-test of lesson 1 to power traces "
                "(ISO/IEC 17825).",
            ],
            "example": block(
                "Hamming-weight model, key byte k = 0x2b, eight traces (plaintexts chosen to keep the example short)",
                "p    p ⊕ k   S(p ⊕ k)   HW   measured power",
                "11   3a      80         1    1.3",
                "1d   36      05         2    1.8",
                "08   23      26         3    3.1",
                "02   29      a5         4    3.6",
                "1a   31      c7         5    5.2",
                "0b   20      b7         6    6.0",
                "0d   26      f7         7    6.9",
                "56   7d      ff         8    8.3",
                "guess 0x2b: ρ = 0.995    best wrong guess 0xc3: ρ = −0.756    0x2b ranks first by |ρ| of 256",
            ),
            "pitfall": (
                "Assuming that constant-time code also resists power analysis. The timing is constant, but the "
                "current drawn still depends on the Hamming weight of the data being processed."
            ),
            "question": question(
                SC + "-3-q", SC + "-3",
                "In correlation power analysis on the first AES round, what does the attacker correlate with the "
                "measured power for each key guess k?",
                [
                    "The predicted leakage HW(S(p ⊕ k)) for each known plaintext p",
                    "The Hamming weight of each ciphertext block it observes",
                    "The total running time of each encryption on the device",
                    "The Hamming weight of the key guess k itself, for every trace",
                ],
                "a",
                "Each guess predicts an intermediate value that depends on the key and on known data. Only the correct "
                "guess predicts the values the chip really processed, so its predicted Hamming weights correlate best "
                "with the power. The guess's own weight is the same for every trace and cannot correlate.",
            ),
        },
        {
            "id": SC + "-4",
            "title": "Constant-time implementation principles",
            "paragraphs": [
                "Constant-time code does not mean that every call takes the same wall-clock time. It means that the "
                "sequence of instructions, the memory addresses accessed and the branches taken do not depend on "
                "secret data. Three rules follow. No branch may depend on a secret. No memory index may depend on a "
                "secret. No instruction whose duration depends on its operands may process a secret: integer division "
                "and modulo are variable time on many processors, which is how the KyberSlash timing leaks arose in "
                "ML-KEM (Kyber) code that divided secret-dependent values. Public values, such as message lengths and "
                "public keys, may influence timing, so the analysis starts by marking which data is secret.",
                "The standard techniques replace decisions with arithmetic. A comparison ORs the XOR of every byte "
                "pair into one accumulator and tests it once at the end. A selection uses a mask: mask = 0 − bit is "
                "all ones or all zeros, and (a & mask) | (b & ~mask) picks a or b without a branch. Scalar "
                "multiplication uses a Montgomery ladder with conditional swaps, and a table lookup reads the whole "
                "table and keeps the wanted entry with masks. In practice, call a vetted function: hmac.compare_digest "
                "in Python, crypto.timingSafeEqual in Node.js, CRYPTO_memcmp in OpenSSL or sodium_memcmp in "
                "libsodium. Compilers can turn masks back into branches, so check the generated machine code.",
                "Verification combines three approaches. Statistical tools such as dudect run the code on two input "
                "classes, measure cycle counts and apply Welch's t-test, reporting a leak when |t| > 4.5. Dynamic "
                "analysis marks secret memory as uninitialized in a tool such as Valgrind Memcheck, so every branch or "
                "memory index derived from a secret is reported, independent of noise. Formal tools prove constant-time "
                "behaviour of compiled code for all inputs. Each has limits: a passing t-test covers only the inputs "
                "and the number of measurements tried, and none of these methods addresses power, electromagnetic or "
                "fault attacks. Keep such tests in continuous integration, because a compiler upgrade can silently "
                "reintroduce a leak.",
            ],
            "example": block(
                "early exit (leaks the first mismatch)       constant time (same work for any contents)",
                "for (i = 0; i < n; i++)                     diff = 0;",
                "    if (a[i] != b[i]) return 0;             for (i = 0; i < n; i++)",
                "return 1;                                       diff |= a[i] ^ b[i];",
                "                                            return diff == 0;",
                "",
                "loop iterations, n = 16, tags differing at byte 0, 7 and 15, then equal tags:",
                "early exit      1   8  16  16",
                "constant time  16  16  16  16",
            ),
            "pitfall": (
                "Adding a random delay to hide a leak. Averaging many measurements removes random delays, while the "
                "secret-dependent difference stays."
            ),
            "question": question(
                SC + "-4-q", SC + "-4",
                "Which change makes a MAC tag comparison constant time?",
                [
                    "Comparing the two tags as lowercase hex strings with ===",
                    "Adding a random delay of up to 1 ms after the comparison",
                    "Comparing only the first 8 bytes of each tag to halve the work",
                    "ORing the XOR of all byte pairs into one value, tested once",
                ],
                "d",
                "Accumulating differences reads every byte whatever the contents and makes one decision at the end. "
                "String equality exits early, random delays average out, and truncating the tag weakens it without "
                "removing the early exit.",
            ),
        },
    ],
    "formulas": [
        {
            "title": "Welch's t-test (leakage detection)",
            "equation": "t = (x̄₁ − x̄₂) / √(s₁²/n₁ + s₂²/n₂),  leakage detected when |t| > 4.5",
            "symbols": "x̄ᵢ: mean of class i; sᵢ²: sample variance of class i (divided by nᵢ − 1); nᵢ: number of measurements",
            "assumptions": "Independent measurements of two input classes (fixed versus random, or matching versus non-matching guesses); 4.5 is the TVLA convention.",
            "example": "x̄₁ = 58.167 ns, x̄₂ = 52.150 ns, s₁² = 0.1107, s₂² = 0.0750, n₁ = n₂ = 6: t = 6.017 / √(0.01844 + 0.01250) = 6.017 / 0.1759 = 34.2, so leakage is detected.",
        },
        {
            "title": "Pearson correlation (CPA)",
            "equation": "ρ = Σ(hᵢ − h̄)(pᵢ − p̄) / √(Σ(hᵢ − h̄)² · Σ(pᵢ − p̄)²)",
            "symbols": "hᵢ: predicted leakage HW(S(pᵢ ⊕ k)) of trace i for key guess k; pᵢ: measured power of trace i; h̄, p̄: means",
            "assumptions": "Leakage is roughly linear in the Hamming weight; the guesses are ranked by |ρ| at the best point in time.",
            "example": "For the eight traces of lesson 3: guess 0x2b gives ρ = 0.995 and the best wrong guess 0xc3 gives ρ = −0.756, so 0x2b ranks first.",
        },
        {
            "title": "Hamming-weight leakage model",
            "equation": "P = a · HW(v) + b + N,  N ~ Normal(0, σ²)",
            "symbols": "P: power sample; v: the processed value; HW(v): its number of 1 bits; a, b: device constants; σ: noise level",
            "assumptions": "A simplified model; real devices also leak Hamming distances and depend on the circuit.",
            "example": "v = S(0x00 ⊕ 0x2b) = S(0x2b) = 0xf1 = 11110001 in binary, so HW(v) = 5 and with a = 1, b = 0 the noise-free leakage is 5.",
        },
    ],
    "lab": {
        "tool": "side-channel",
        "preset": {"attack": "timing", "comparison": "early-exit", "secret": "7f3a9c", "noise": 2, "samples": 50,
                   "seed": 11},
        "title": "Timing and power side channels on synthetic data",
        "brief": (
            "Recover a secret from an early-exit comparison in a timing model, measure the leak with Welch's t-test, "
            "compare a constant-time comparison, then rank AES key-byte guesses by correlation power analysis. All "
            "data is synthetic, seeded and generated in the browser."
        ),
    },
    "steps": [
        "With **Attack** set to timing and **Comparison** set to early-exit, press **Run**. Watch the mean time of each guess for the first byte and the byte-by-byte recovery of the **Secret**.",
        "Press **Compare** to pin the early-exit run, set **Comparison** to constant-time and press **Run**. Read the mean times and Welch's |t| of both runs side by side.",
        "Return to early-exit, raise **Timing noise (ns)** to 20 and press **Run**. Then raise **Samples per guess** step by step and note how many samples the recovery needs at this noise level.",
        "Set **Attack** to power, keep **Key byte** at 2b and **Traces** at 400, and press **Run**. Find the key guess with the highest correlation and how far it stands above the others.",
        "Raise **Power noise** to 4, lower **Traces** to 50 and press **Run**. Check whether the correct guess still stands out, then change **Seed** and run again to see how much the result depends on one data set.",
    ],
    "expected": (
        "With the early-exit comparison, the guess that matches the next byte of the secret has a visibly longer mean "
        "time, Welch's |t| between matching and non-matching guesses exceeds 4.5, and the lab rebuilds the secret one "
        "byte at a time. With the constant-time comparison the mean times overlap, |t| stays below 4.5 and no byte "
        "stands out."
    ),
    "challenge": {
        "task": (
            "A fictional lock maker ships this deliberately variable-time firmware code (JavaScript for the exercise): "
            "verifyTag(expected, received) returns false at the first differing byte; selectKey(bit, keyA, keyB) "
            "returns bit ? keyA : keyB where bit is secret; and subBytes(x) returns SBOX[x] where x = plaintext ⊕ key. "
            "Identify every leak, rewrite the three functions without secret-dependent branches, memory indexes or "
            "early exits, and show evidence that the repaired code works and no longer leaks timing."
        ),
        "acceptance": [
            "Each leak is named with its channel: the early return in verifyTag (timing of the first mismatch), the branch on the secret bit in selectKey (timing and branch prediction) and the secret-indexed SBOX lookup (cache).",
            "verifyTag accumulates the XOR of all byte pairs and decides once at the end; only a length mismatch, which is public, may return early.",
            "selectKey uses a mask (mask = 0 − bit) instead of a branch, and subBytes avoids secret-dependent indexing (bitsliced code, a full-table scan with masks, or hardware AES).",
            "Functional tests pass for equal tags, a difference in the first byte, a difference in the last byte and tags of different lengths.",
            "A Welch t-test on timings of the original and repaired verifyTag (or the lab's timing attack) shows |t| > 4.5 before and no detected leakage after, with the limits of that evidence stated.",
            "The write-up states what constant time does not cover: power and electromagnetic leakage, fault attacks, and compiler changes that must be checked in the generated code.",
        ],
    },
    "practice": [
        question(
            SC + "-p1", SC + "-1",
            "A test compares 10,000 timing measurements with a fixed input against 10,000 with random inputs and "
            "finds t = 7.9. What can you conclude?",
            [
                "The timing depends on the input data, since |t| > 4.5",
                "The implementation is constant time, since t is positive",
                "The secret key has been recovered from the measurements",
                "Nothing yet, since t must exceed 100 before it matters",
            ],
            "a",
            "|t| above the conventional threshold of 4.5 means that the two classes have different mean times with "
            "very high confidence, so the code leaks. It does not mean that a key has been recovered; that needs an "
            "attack.",
        ),
        question(
            SC + "-p2", SC + "-2",
            "Why does a Flush+Reload attack need memory that is shared between the attacker and the victim?",
            [
                "It measures the power drawn by the shared memory chips",
                "It times reloads of cache lines that the victim also uses",
                "It needs administrator rights, which shared memory provides",
                "It decrypts the victim's memory pages directly",
            ],
            "b",
            "Flush+Reload works on lines that both processes map, such as a shared library. After flushing a line, "
            "the attacker times its reload: if the victim touched the line in the meantime, it is back in the cache "
            "and the reload is fast.",
        ),
        question(
            SC + "-p3", SC + "-3",
            "In correlation power analysis where noise dominates, the noise standard deviation doubles. Roughly how "
            "many more traces does the attack need?",
            [
                "Twice as many",
                "√2 times as many",
                "Four times as many",
                "The same number, because correlation ignores noise",
            ],
            "c",
            "When noise dominates, the correlation of the correct guess falls roughly in proportion to 1/σ, and the "
            "number of traces needed grows like 1/ρ². Doubling σ halves ρ and so multiplies the traces by about four.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            question(
                SC + "-e1", SC + "-4",
                "Which operation on a secret value is a timing risk on many processors even in code without branches?",
                [
                    "An XOR of two secret registers",
                    "An addition of two secret 32-bit integers",
                    "A bitwise AND of a secret with a mask",
                    "A division or modulo of a secret value",
                ],
                "d",
                "Division and modulo instructions take a time that depends on their operands on many processors. "
                "This caused the KyberSlash leaks in ML-KEM code. XOR, addition and AND run in constant time on "
                "common processors.",
            ),
            question(
                SC + "-e2", SC + "-2",
                "Which measure removes the cache leak of table-based AES instead of only making it noisier?",
                [
                    "Encrypting every block twice and keeping the second result",
                    "Adding random delays between the rounds of each encryption",
                    "Hardware AES instructions or bitsliced code",
                    "Switching from a 128-bit key to a 256-bit key",
                ],
                "c",
                "The leak comes from memory addresses that depend on the key. Hardware AES instructions and bitsliced "
                "software contain no secret-indexed loads, so nothing reaches the cache. Delays, repetition and "
                "longer keys keep the secret-dependent addresses.",
            ),
            question(
                SC + "-e3", SC + "-3",
                "A smart card runs an AES implementation that is perfectly constant time. Which attack remains a "
                "serious concern?",
                [
                    "A timing attack on its tag comparison",
                    "Correlation power analysis on the S-box outputs",
                    "A brute-force search of the 128-bit key",
                    "A length-extension attack on AES",
                ],
                "b",
                "Constant time removes timing leaks, but the current drawn still depends on the processed data. An "
                "attacker holding the card can record power traces and run CPA. Brute force of 128 bits is "
                "infeasible, and length extension concerns hash functions.",
            ),
            question(
                SC + "-e4", SC + "-1",
                "Averaging n independent timing measurements divides the noise standard deviation of the mean by √n. "
                "How many measurements per guess reduce that noise by a factor of 10?",
                [
                    "10",
                    "20",
                    "100",
                    "1,000",
                ],
                "c",
                "The noise of the mean is σ/√n, so a factor of 10 needs √n = 10, that is n = 100 measurements per "
                "guess. This is why noise only slows a timing attack down.",
            ),
            question(
                SC + "-e5", SC + "-4",
                "Why does a passing t-test from a tool such as dudect not prove that an implementation is free of "
                "timing leaks?",
                [
                    "It shows no leak only for the inputs and sample sizes tried",
                    "The t-test cannot be applied to timing measurements at all",
                    "dudect only works on hardware AES, not on software",
                    "A t-test proves a leak only when |t| is below 4.5",
                ],
                "a",
                "A statistical test can reveal a dependence on the data but cannot exclude one: other inputs, more "
                "measurements or another compiler may expose a leak. Dynamic or formal analysis of the compiled code "
                "complements it.",
            ),
        ],
    },
    "sources": [
        {"title": "Kocher: Timing Attacks on Implementations of Diffie-Hellman, RSA, DSS, and Other Systems (CRYPTO '96)", "url": "https://doi.org/10.1007/3-540-68697-5_9"},
        {"title": "Kocher, Jaffe, Jun: Differential Power Analysis (CRYPTO '99)", "url": "https://doi.org/10.1007/3-540-48405-1_25"},
        {"title": "Goodwill et al.: A testing methodology for side-channel resistance validation (NIST NIAT 2011)", "url": "https://csrc.nist.gov/csrc/media/events/non-invasive-attack-testing-workshop/documents/08_goodwill.pdf"},
        {"title": "Reparaz, Balasch, Verbauwhede: Dude, is my code constant time? (IACR ePrint 2016/1123)", "url": "https://eprint.iacr.org/2016/1123"},
        {"title": "BearSSL: Constant-Time Crypto", "url": "https://www.bearssl.org/constanttime.html"},
    ],
}


# ---------------------------------------------------------------------------------------------------
# 23 Secure Cryptographic Implementation
# ---------------------------------------------------------------------------------------------------

IMPL = "crypto-implementation-security"

# The lab's preset source: a fictional service with one deliberate flaw for each review rule of §6.
NOTES_SERVICE_SOURCE = block(
    "// notes-service.js: a fictional teaching sample with deliberate flaws. Do not reuse it.",
    "const crypto = require('node:crypto')",
    "const https = require('node:https')",
    "",
    "const SIGNING_KEY = 'notes-signing-key-2026-do-not-share'",
    "const STATIC_IV = Buffer.alloc(16, 0)",
    "",
    "function newSessionToken() {",
    "  return Math.random().toString(36).slice(2)",
    "}",
    "",
    "function encryptNote(key, text) {",
    "  const cipher = crypto.createCipheriv('aes-256-cbc', key, STATIC_IV)",
    "  return Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])",
    "}",
    "",
    "function encryptSearchIndex(key, data) {",
    "  const cipher = crypto.createCipheriv('aes-128-ecb', key, null)",
    "  return Buffer.concat([cipher.update(data), cipher.final()])",
    "}",
    "",
    "function hashPassword(password) {",
    "  return crypto.createHash('md5').update(password).digest('hex')",
    "}",
    "",
    "function deriveExportKey(password, salt) {",
    "  return crypto.pbkdf2Sync(password, salt, 10000, 32, 'sha256')",
    "}",
    "",
    "function verifyWebhook(body, signature) {",
    "  const expected = crypto.createHmac('sha256', SIGNING_KEY).update(body).digest('hex')",
    "  return expected === signature",
    "}",
    "",
    "const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 })",
    "const backupAgent = new https.Agent({ rejectUnauthorized: false })",
)

IMPLEMENTATION_COURSE = {
    "id": IMPL,
    "version": 1,
    "order": 23,
    "level": "advanced",
    "category": "implementation",
    "title": "Secure Cryptographic Implementation",
    "summary": (
        "Most cryptographic failures are implementation bugs, not broken algorithms. Review code for memory "
        "errors, ambiguous encodings, unvalidated input, leaked keys and misused libraries, and test it with "
        "known-answer, negative and fuzz tests."
    ),
    "difficulty": "Advanced",
    "minutes": 100,
    "prerequisites": ["crypto-mac-kdf", "crypto-key-management"],
    "objectives": [
        "Identify memory-safety and error-handling bugs in cryptographic code and explain how attackers exploit them",
        "Validate lengths, encodings and public keys, and authenticate structured data with unambiguous encodings",
        "Keep keys out of source code and logs, separate keys by purpose and state the limits of zeroization",
        "Review and repair code that uses ECB, static IVs, weak password hashing or non-constant-time comparisons",
        "Test cryptographic code with known-answer tests, Wycheproof vectors, negative tests and fuzzing",
    ],
    "lessons": [
        {
            "id": IMPL + "-1",
            "title": "Memory-safe cryptographic engineering",
            "paragraphs": [
                "Cryptographic code fails more often at its edges than in its mathematics: in parsers, buffers, "
                "length fields and error paths. In languages without memory safety, such as C and C++, a missing "
                "bounds check becomes a read or write outside a buffer. Heartbleed (CVE-2014-0160) is the classic "
                "case. The TLS heartbeat handler of a widely used library copied as many bytes as the request "
                "claimed, up to 64 KiB, without comparing that claim with the real record length. Every request "
                "returned adjacent memory to the sender, and that memory held private keys, session cookies and "
                "passwords. Use-after-free, double free, uninitialized reads and integer overflow in length "
                "arithmetic belong to the same family.",
                "Memory-safe languages such as Rust, Go, Java, C# and Python remove most of these bug classes by "
                "construction, and TLS libraries written in them are now in production use. Where C remains, keep "
                "parsers small, compute lengths in wide types and check them before use, and run the test suite "
                "under sanitizers (AddressSanitizer, UndefinedBehaviorSanitizer) and fuzzers. Formally verified "
                "primitives, such as HACL* and fiat-crypto, prove memory safety and functional correctness for the "
                "core arithmetic. Do not write your own ASN.1, DER or certificate parser: use the one your "
                "maintained cryptographic library already tests.",
                "Memory safety does not prevent logic errors. A duplicated goto fail; line in one TLS library (2014) "
                "skipped the signature check for every connection. Many C verification APIs return 1 for valid, 0 for "
                "invalid and a negative number for an error, so the test if (verify(...)) accepts every error as a "
                "valid signature; compare with == 1 instead. Fail closed: an exception, a timeout or an unknown "
                "algorithm must lead to rejection, never to a default that accepts. Every return value of a "
                "cryptographic call is part of the security decision and must be checked.",
            ],
            "example": block(
                "Heartbeat message: type (1 byte) | payload_length (2 bytes) | payload | padding (at least 16 bytes)",
                "",
                "vulnerable: trusts the length field inside the message",
                "    payload = read_uint16(p);          /* attacker-controlled, up to 65535 */",
                "    memcpy(reply, p + 2, payload);     /* reads past the end of a 19-byte record */",
                "",
                "fixed: compares the claim with the bytes actually received",
                "    if (1 + 2 + payload + 16 > record_length) return DISCARD;",
                "",
                "record_length = 19, payload = 65535:  1 + 2 + 65535 + 16 = 65554 > 19  ->  discard",
            ),
            "pitfall": (
                "Trusting a length field from the network. Every length read from input must be checked against the "
                "bytes actually received before it is used to copy, allocate or index."
            ),
            "question": question(
                IMPL + "-1-q", IMPL + "-1",
                "A heartbeat message claims a 65,535-byte payload, but its record holds only 19 bytes. What must the "
                "parser do?",
                [
                    "Copy 65,535 bytes and let the peer ignore what it does not need",
                    "Discard the message, because the claimed length exceeds the record",
                    "Echo 65,535 zero bytes so that no memory is disclosed",
                    "Truncate the claim to 16 bytes and echo that part of the record",
                ],
                "b",
                "The length inside the message is attacker-controlled. RFC 6520 and the Heartbleed fix both say to "
                "discard a message whose claimed length does not fit the record; echoing anything else either leaks "
                "memory or invents data.",
            ),
        },
        {
            "id": IMPL + "-2",
            "title": "Input validation and encoding",
            "paragraphs": [
                "Signatures and MACs authenticate bytes, not meanings. If one value has several valid encodings, an "
                "attacker may produce a different input that still verifies, or make two parties disagree about what "
                "was signed. DER, the encoding of X.509 and ECDSA signatures, has exactly one encoding per value, and "
                "verifiers must reject anything else; lax BER parsing has made signatures malleable. Verifiers of "
                "RSA PKCS #1 v1.5 signatures that parsed the padded block loosely, instead of building the expected "
                "encoding and comparing it byte for byte, accepted forged signatures when e = 3 (Bleichenbacher, "
                "2006). The rule is to parse strictly, or to re-encode and compare.",
                "Lengths need the same care. A verifier that compares only as many tag bytes as it received accepts a "
                "1-byte tag after at most 256 guesses, so check the exact length first. Nonces, keys and ciphertexts "
                "have fixed or bounded lengths as well. Data built from several fields needs an unambiguous encoding "
                "before it is authenticated: the fields (\"alice\", \"admin\") and (\"alic\", \"eadmin\") concatenate "
                "to the same bytes and therefore to the same MAC. Length prefixes, a fixed-width layout or a "
                "canonical format such as deterministic CBOR or canonical JSON remove the ambiguity.",
                "Public keys are input too. For elliptic-curve Diffie-Hellman on curves such as P-256, a received "
                "point must be checked to lie on the curve and not be the point at infinity; otherwise an "
                "invalid-curve attack sends points of small order on weaker curves and learns the private key piece by "
                "piece. X25519 was designed so that every 32-byte string is a safe input, but low-order points give an "
                "all-zero shared secret, and RFC 7748 Section 6.1 describes the check for it. ML-KEM requires an input "
                "check on encapsulation keys (FIPS 203 Section 7.2). Validate first, then use: never process data "
                "whose checks failed.",
            ],
            "example": block(
                "key = \"teaching-key\" (teaching value)",
                "fields (\"alice\", \"admin\") -> bytes \"aliceadmin\"",
                "fields (\"alic\", \"eadmin\") -> bytes \"aliceadmin\"",
                "HMAC-SHA-256(key, \"aliceadmin\")     = bbaf4d4fb28107d49633b6a2e6ec6d408fe64aaccd7b26cd80e2c557157bed1d",
                "                                      the same tag for both field lists",
                "",
                "length-prefixed encoding",
                "HMAC-SHA-256(key, \"5:alice5:admin\") = d4bf56d9f8a159dac7341774710733afbc8afe5e19bc92da23542b092d450741",
                "HMAC-SHA-256(key, \"4:alic6:eadmin\") = fbc65155ce25ac43828730eb5b2acb82264a5740d0dd237e9f33c9b60a344298",
            ),
            "pitfall": (
                "Verifying a tag by comparing only the bytes the sender supplied. A truncated tag then needs very few "
                "guesses; reject any tag whose length differs from the expected length."
            ),
            "question": question(
                IMPL + "-2-q", IMPL + "-2",
                "A service authenticates (username, role) with HMAC over username ‖ role. Why must it encode the "
                "fields unambiguously first?",
                [
                    "Because HMAC only accepts inputs of one fixed length",
                    "Because plain concatenation makes the HMAC slower to compute",
                    "Because the role field must stay secret from the user",
                    "Because two field lists can give the same bytes and tag",
                ],
                "d",
                "(\"alice\", \"admin\") and (\"alic\", \"eadmin\") both become \"aliceadmin\", so a tag issued for one "
                "is valid for the other. Length prefixes or a canonical structured format make every field list map to "
                "different bytes.",
            ),
            "checks": [
                {"fn": "hash.hmacSha256", "args": ["teaching-key", "aliceadmin"],
                 "expect": "bbaf4d4fb28107d49633b6a2e6ec6d408fe64aaccd7b26cd80e2c557157bed1d"},
                {"fn": "hash.hmacSha256", "args": ["teaching-key", "5:alice5:admin"],
                 "expect": "d4bf56d9f8a159dac7341774710733afbc8afe5e19bc92da23542b092d450741"},
                {"fn": "hash.hmacSha256", "args": ["teaching-key", "4:alic6:eadmin"],
                 "expect": "fbc65155ce25ac43828730eb5b2acb82264a5740d0dd237e9f33c9b60a344298"},
            ],
        },
        {
            "id": IMPL + "-3",
            "title": "Key and secret handling",
            "paragraphs": [
                "A key written in source code is in every clone of the repository, in its history, in build artifacts "
                "and in container images. Anyone with read access, or a leaked backup, holds it, and rotating it needs "
                "a code change. Keep keys in a secret manager, a key management service (KMS) or a hardware security "
                "module (HSM), and load them at run time by key id. Envelope encryption goes further: data keys are "
                "wrapped by a key-encryption key that never leaves the KMS. Environment variables are better than "
                "code but leak through crash reports, child processes and debugging tools. Scan commits for secrets, "
                "and when a key was committed, revoke and rotate it: deleting the commit does not remove the copies.",
                "Use one key for one purpose. A key that both encrypts and authenticates, or signs two kinds of "
                "messages, invites cross-protocol attacks. Derive purpose-specific keys from one master key with HKDF "
                "and distinct info labels, and give each key an identifier so that ciphertexts name the key version "
                "they need. NIST SP 800-57 Part 1 Rev. 5 describes cryptoperiods and the key states from "
                "pre-activation to destruction; rotation limits how much data one compromised key exposes, and "
                "destroying retired keys ends the exposure.",
                "Erase secrets when they are no longer needed, and know the limits. In C, a compiler may delete a "
                "memset of a buffer that is not read again, so use explicit_bzero, memset_s or OPENSSL_cleanse. In "
                "garbage-collected languages such as Python, JavaScript and Java, strings are immutable and copies "
                "remain until the collector reuses the memory; keep secrets in byte arrays, keep their lifetime short "
                "and treat zeroization as best effort. Swap space and core dumps can hold secrets too. Never log "
                "keys, passwords, tokens or plaintext: wrap secrets in types whose text form is redacted, and keep "
                "exception messages free of secret values.",
            ],
            "example": block(
                "master key (IKM) = a0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebf  (teaching value)",
                "salt             = 000102030405060708090a0b0c0d0e0f",
                "enc key = HKDF-SHA-256(IKM, salt, info = \"vault enc v1\", 32)",
                "        = 361586cebfe8e24871c9348fae5e8c066cdd1c61af05a552d9099b958692e025",
                "mac key = HKDF-SHA-256(IKM, salt, info = \"vault mac v1\", 32)",
                "        = ea92c24a62d1e14511ac2dd5b7b77fea8efcb78a39bce60373b21292512e1e3b",
                "",
                "log line with a wrapper type:  loaded master key Secret(<redacted, 32 bytes>)",
            ),
            "pitfall": (
                "Deleting a leaked key from the latest commit and continuing to use it. The key remains in the "
                "history and in every clone, so it must be revoked and rotated."
            ),
            "question": question(
                IMPL + "-3-q", IMPL + "-3",
                "A developer committed a webhook signing key to a public repository yesterday. What is the correct "
                "response?",
                [
                    "Revoke and rotate the key, move it to a secret manager and scan for other secrets",
                    "Rewrite the history to remove the commit; nothing else is needed",
                    "Make the repository private so that nobody else can read it",
                    "Base64-encode the key in the next commit so that it is not readable",
                ],
                "a",
                "Once published, the key must be treated as known: clones, forks and caches keep it whatever happens "
                "to the history. Only revocation and rotation end its validity, and Base64 is an encoding, not "
                "protection.",
            ),
            "checks": [
                {"fn": "hash.hkdfSha256",
                 "args": ["a0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebf",
                          "000102030405060708090a0b0c0d0e0f", "7661756c7420656e63207631", 32],
                 "expect": "361586cebfe8e24871c9348fae5e8c066cdd1c61af05a552d9099b958692e025"},
                {"fn": "hash.hkdfSha256",
                 "args": ["a0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebf",
                          "000102030405060708090a0b0c0d0e0f", "7661756c74206d6163207631", 32],
                 "expect": "ea92c24a62d1e14511ac2dd5b7b77fea8efcb78a39bce60373b21292512e1e3b"},
            ],
        },
        {
            "id": IMPL + "-4",
            "title": "Secure library integration and implementation testing",
            "paragraphs": [
                "Prefer high-level, misuse-resistant interfaces: an AEAD API that generates nonces itself (libsodium's "
                "crypto_secretbox_easy, Tink's AEAD, pyca's Fernet) or that takes a nonce and rejects a wrong length. "
                "Choose current defaults: AES-256-GCM or ChaCha20-Poly1305 for data, Ed25519 or ECDSA P-256 for "
                "signatures, X25519 or hybrid X25519MLKEM768 for key exchange, Argon2id (m = 19 MiB, t = 2, p = 1) or "
                "PBKDF2-HMAC-SHA-256 with 600,000 iterations for passwords, as the OWASP Password Storage Cheat Sheet "
                "recommends. Use low-level \"hazmat\" layers only when a protocol requires them. Check every return "
                "value, pin library versions and follow their security advisories.",
                "Tests catch what reviews miss. Known-answer tests (KATs) compare outputs with published vectors, such "
                "as RFC 4231 for HMAC or the NIST CAVP vectors, and expose byte-order and parameter mistakes that a "
                "round trip hides. Negative tests prove rejection: a flipped tag bit, a truncated tag, changed "
                "associated data, an invalid curve point. Project Wycheproof, now maintained by C2SP, publishes "
                "thousands of such vectors for known attacks on AEADs, signatures and key agreement. Property tests "
                "check general rules, such as decrypt(encrypt(m)) = m for random m, and differential tests compare two "
                "independent implementations.",
                "Fuzzing finds the memory errors of lesson 1. A coverage-guided fuzzer such as libFuzzer or AFL++ "
                "mutates inputs to reach new code in parsers and decoders, while sanitizers turn silent corruption "
                "into crashes; services such as OSS-Fuzz run fuzzers continuously on open-source libraries. Add the "
                "constant-time tests of the side-channel course and a rule-based review like this course's lab. Run "
                "everything in continuous integration on every change. A pattern-based review finds known mistakes "
                "but not logic errors, so an expert review of the design remains necessary.",
            ],
            "example": block(
                "known-answer tests (must match byte for byte)",
                "RFC 4231 test case 2: HMAC-SHA-256(\"Jefe\", \"what do ya want for nothing?\")",
                "  = 5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843                    pass",
                "RFC 7914 Section 11: PBKDF2-HMAC-SHA-256(\"passwd\", \"salt\", c = 1, dkLen = 64)",
                "  = 55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783   pass",
                "negative tests",
                "  tag with its last bit flipped        rejected",
                "  16-byte tag truncated to 1 byte      rejected",
                "  AES-GCM associated data changed      rejected",
            ),
            "pitfall": (
                "Testing only that decryption returns what encryption produced. A round trip with the wrong mode, "
                "byte order or key derivation still succeeds; add known-answer and negative tests."
            ),
            "question": question(
                IMPL + "-4-q", IMPL + "-4",
                "An AES-GCM wrapper passes a round-trip test. Which additional test best shows that it rejects "
                "forgeries?",
                [
                    "Encrypting the same message twice and comparing both outputs",
                    "Measuring how many messages per second the wrapper encrypts",
                    "Decrypting with one tag bit flipped and expecting an error",
                    "Checking that every ciphertext is longer than its plaintext",
                ],
                "c",
                "Rejection of modified input is the security property of an AEAD, and only a negative test exercises "
                "it. Speed, length and repeated encryptions say nothing about whether forgeries are detected.",
            ),
            "checks": [
                {"fn": "hash.hmacSha256", "args": ["Jefe", "what do ya want for nothing?"],
                 "expect": "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"},
                {"fn": "hash.pbkdf2Sha256", "args": ["passwd", "salt", 1, 64],
                 "expect": "55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Random nonce collision bound",
            "equation": "Pr[some nonce repeats] ≈ q² / 2^(n+1)",
            "symbols": "q: number of messages encrypted under one key; n: nonce length in bits",
            "assumptions": "Nonces drawn uniformly at random; q much smaller than 2^(n/2). One repeated nonce in AES-GCM reveals the XOR of two plaintexts and allows tag forgeries.",
            "example": "n = 96, q = 2^32: 2^64 / 2^97 = 2^−33 ≈ 1.2 × 10^−10, which is why NIST SP 800-38D limits random 96-bit IVs to 2^32 messages per key.",
        },
        {
            "title": "Guessing a truncated tag",
            "equation": "expected guesses ≈ 2^(8·L − 1), at most 2^(8·L)",
            "symbols": "L: number of tag bytes the verifier actually compares",
            "assumptions": "The verifier answers valid or invalid for each guess and has no rate limit.",
            "example": "A verifier that compares only the received bytes accepts L = 1: at most 2^8 = 256 guesses. A full 16-byte tag needs up to 2^128.",
        },
    ],
    "lab": {
        "tool": "code-review",
        "preset": {"source": NOTES_SERVICE_SOURCE},
        "title": "Review a fictional notes service",
        "brief": (
            "Run a rule-based review of a fictional notes service that contains one deliberate flaw for every rule, "
            "read each finding's line, severity, explanation and fix, repair the code and review it again, then check "
            "the webhook sample's HMAC against the RFC 4231 test vectors."
        ),
    },
    "steps": [
        "Read the preset **Source**, a fictional notes service, and write down every problem you can find before the tool helps you.",
        "Press **Review** and compare the findings with your list. Each finding names a line, a severity, an explanation and a fix.",
        "In **Source**, replace Math.random with crypto.randomBytes(32).toString('base64url') and the === comparison with crypto.timingSafeEqual on two equal-length buffers, then press **Review** and check that those findings are gone.",
        "Replace 'aes-256-cbc' and STATIC_IV with 'aes-256-gcm', a fresh 12-byte nonce from crypto.randomBytes for each note and getAuthTag(), then press **Review** again.",
        "Choose the webhook-verifier **Sample** and press **Review** to see its findings and its HMAC run against the RFC 4231 test vectors. Edit its **Source**, then press **Restore sample** to get the original back.",
    ],
    "expected": (
        "With the preset source, **Review** reports findings in all eleven rule categories: a hard-coded secret, "
        "non-cryptographic randomness for a token, ECB mode, a static IV, MD5 for passwords, a fast unsalted password "
        "hash, a non-constant-time tag comparison, encryption without authentication, disabled certificate "
        "verification, RSA below 2048 bits and PBKDF2 below 600,000 iterations, each with its line, severity, "
        "explanation and fix."
    ),
    "challenge": {
        "task": (
            "Review and repair the fictional notes service from the lab preset. Produce a findings table, a repaired "
            "version of the code and the tests that prove the repair. Keys must come from a secret manager, every "
            "flaw must be fixed with a standard construction rather than an invented one, and a new **Review** run "
            "must report no findings."
        ),
        "acceptance": [
            "The findings table lists every flaw with its line, rule, severity, a concrete attack (offline cracking of MD5 hashes, token prediction, ECB pattern leakage, CBC bit flipping, timing forgery of webhook signatures, man in the middle) and the fix.",
            "Notes are encrypted with AES-256-GCM using a fresh 96-bit nonce from crypto.randomBytes for every message and the note id as associated data; the static IV, ECB and unauthenticated CBC are gone.",
            "Passwords use Argon2id (19 MiB, 2 passes, parallelism 1) or PBKDF2-HMAC-SHA-256 with at least 600,000 iterations and a 16-byte random salt per user, and session tokens come from crypto.randomBytes.",
            "Keys are loaded from a secret manager or KMS by key id; the committed signing key is revoked and rotated because it remains in the repository history.",
            "Webhook tags are compared with crypto.timingSafeEqual after an exact length check, RSA keys are at least 3072 bits or replaced by Ed25519, and the HTTPS agent verifies certificates.",
            "Tests pass: RFC 4231 test cases 1 and 2 for the webhook HMAC, AES-GCM round trips, and rejection of a changed ciphertext, tag or associated data.",
        ],
    },
    "practice": [
        question(
            IMPL + "-p1", IMPL + "-3",
            "Which design keeps an encryption key out of the source code and still allows rotation?",
            [
                "Store the key in a constant and change the constant at each release",
                "Store the key in the README file of a private repository",
                "Load it from a KMS by key id; store the id with each ciphertext",
                "Derive the key from the application's name with SHA-256 at startup",
            ],
            "c",
            "A KMS or secret manager keeps the key out of code and history, and a key id in every ciphertext lets the "
            "service decrypt old data while new data uses the new key. A constant, a README or a hash of a public name "
            "is readable by anyone who sees the code.",
        ),
        question(
            IMPL + "-p2", IMPL + "-2",
            "A P-256 ECDH implementation uses any received (x, y) without checks. Which attack does this allow?",
            [
                "An invalid-curve attack that recovers the private key",
                "A length-extension attack on the derived shared secret",
                "A replay of the previous session's ciphertexts",
                "A birthday attack on the 256-bit private key",
            ],
            "a",
            "A point that is not on P-256 lies on another curve, possibly with small subgroups. The shared secret then "
            "reveals the private key modulo small numbers, and several such queries recover it. Checking that the point "
            "is on the curve stops the attack.",
        ),
        question(
            IMPL + "-p3", IMPL + "-1",
            "Which property of a programming language removes the class of bug behind Heartbleed?",
            [
                "Garbage collection of objects that are no longer used",
                "Static typing of all function parameters and results",
                "A cryptographic library built into the standard library",
                "Bounds-checked access that stops reads past a buffer",
            ],
            "d",
            "Heartbleed read memory beyond the end of the received record. A memory-safe language checks every access "
            "against the buffer's bounds, so the read fails instead of returning secrets. Typing and garbage "
            "collection alone do not prevent out-of-bounds reads.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            question(
                IMPL + "-e1", IMPL + "-4",
                "What does Project Wycheproof provide to implementers?",
                [
                    "A certified implementation of AES and the SHA-2 family",
                    "Test vectors for known attacks and edge cases",
                    "A fuzzer that runs continuously on open-source projects",
                    "A public registry of revoked TLS server certificates",
                ],
                "b",
                "Wycheproof, now maintained by C2SP, publishes vectors such as invalid curve points, malleable "
                "signatures and edge-case nonces, each with the expected result, so that a library can test that it "
                "rejects what it must reject.",
            ),
            question(
                IMPL + "-e2", IMPL + "-3",
                "Why may memset() of a key buffer just before free() leave the key in memory in optimized C code?",
                [
                    "The compiler may remove a store that is never read again",
                    "memset() cannot write zeros over a buffer on the heap",
                    "free() first copies the buffer to a new heap location",
                    "The operating system restores freed pages from swap space",
                ],
                "a",
                "Writing to a buffer that is freed right after has no visible effect, so the optimizer may delete it "
                "as a dead store. explicit_bzero, memset_s and OPENSSL_cleanse are designed not to be removed.",
            ),
            question(
                IMPL + "-e3", IMPL + "-2",
                "A verifier compares only the first min(len(received), 16) bytes of a 16-byte tag. How does an "
                "attacker forge a message?",
                [
                    "By flipping one bit of a valid tag",
                    "By replaying an old message with its tag",
                    "By sending a 1-byte tag and trying at most 256 values",
                    "By extending the message with SHA-256 length extension",
                ],
                "c",
                "With a 1-byte tag the verifier compares one byte, so one of 256 values is accepted. Checking that "
                "the received tag is exactly 16 bytes long before comparing restores the full 2^128 work.",
            ),
            question(
                IMPL + "-e4", IMPL + "-1",
                "A C verification function returns 1 for a valid signature, 0 for an invalid one and −1 for an error. "
                "What is wrong with if (verify(sig)) accept();?",
                [
                    "Nothing, because errors are impossible for valid inputs",
                    "It rejects valid signatures because 1 is treated as false",
                    "It runs the verification twice",
                    "It accepts every error as a valid signature, because −1 is true in C",
                ],
                "d",
                "Any non-zero value is true in C, so an error result of −1 passes the test. An attacker who can trigger "
                "an error, for example with a malformed signature, gets accepted. Compare with == 1 and fail closed.",
            ),
            question(
                IMPL + "-e5", IMPL + "-4",
                "Which approach is most effective at finding memory errors in a certificate parser?",
                [
                    "A code review that counts the lines of the parser",
                    "Coverage-guided fuzzing of the parser with sanitizers enabled",
                    "Known-answer tests with three valid certificates",
                    "A round-trip test that encodes and decodes one certificate",
                ],
                "b",
                "Memory errors hide in unusual inputs. A coverage-guided fuzzer generates millions of malformed "
                "certificates that reach new code paths, and sanitizers turn each out-of-bounds access into a crash. A "
                "few valid inputs never reach those paths.",
            ),
        ],
    },
    "sources": [
        {"title": "Project Wycheproof (C2SP)", "url": "https://github.com/C2SP/wycheproof"},
        {"title": "OWASP Password Storage Cheat Sheet", "url": "https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html"},
        {"title": "RFC 4231: Identifiers and Test Vectors for HMAC-SHA-224, HMAC-SHA-256, HMAC-SHA-384, and HMAC-SHA-512", "url": "https://www.rfc-editor.org/rfc/rfc4231"},
        {"title": "NIST SP 800-57 Part 1 Rev. 5: Recommendation for Key Management", "url": "https://csrc.nist.gov/pubs/sp/800/57/pt1/r5/final"},
        {"title": "NIST Cryptographic Algorithm Validation Program (CAVP)", "url": "https://csrc.nist.gov/projects/cryptographic-algorithm-validation-program"},
    ],
}


# ---------------------------------------------------------------------------------------------------
# 24 Advanced Cryptography Capstone
# ---------------------------------------------------------------------------------------------------

CAP = "crypto-advanced-capstone"

CAPSTONE_COURSE = {
    "id": CAP,
    "version": 1,
    "order": 24,
    "level": "advanced",
    "category": "capstone",
    "title": "Advanced Cryptography Capstone",
    "summary": (
        "Design, threat-model, build and test a secure document exchange: Ed25519 identities, ephemeral X25519 "
        "with HKDF-SHA-256, AES-256-GCM, signed headers, key rotation and replay protection, with the "
        "documentation and evidence a review needs."
    ),
    "difficulty": "Advanced",
    "minutes": 120,
    "prerequisites": ["crypto-elliptic-curves", "crypto-security-models", "crypto-tls", "crypto-side-channels",
                      "crypto-implementation-security"],
    "objectives": [
        "Design a document exchange protocol from Ed25519 identities, ephemeral X25519, HKDF-SHA-256 and AES-256-GCM",
        "State formal security requirements with an adversary model and the assumptions each requirement depends on",
        "Build a threat model that covers spoofing, tampering, metadata leaks, replay, downgrade and key compromise",
        "Verify the implementation with known-answer, negative, rotation, replay and canonical-encoding tests",
        "Document the limitations of the platform honestly in a security limitations report",
    ],
    "lessons": [
        {
            "id": CAP + "-1",
            "title": "Protocol architecture",
            "paragraphs": [
                "The capstone combines the advanced courses into one system: a platform on which members of the "
                "fictional firm Harbor Analytics send documents to each other. Only the named recipient may read a "
                "document, the recipient must be able to check who sent it and that nothing changed, and old keys "
                "must be retired safely. The architecture has four parts. A directory publishes each user's "
                "long-term Ed25519 identity key and current X25519 encryption key with its key id (kid). The sender "
                "application builds an envelope. Storage or a relay carries envelopes without being trusted. The "
                "recipient application verifies and decrypts. Every arrow between these parts crosses a trust "
                "boundary, and the design must say what crosses it and who can change it.",
                "To send, the application generates a fresh ephemeral X25519 key pair (e, E) and computes X25519(e, R) "
                "with the recipient's public key R. HKDF-SHA-256 turns this shared secret into a 32-byte AES-256-GCM "
                "key and a 12-byte nonce. Its salt is E ‖ R and its info is a canonical encoding of the sender, the "
                "key id, the suite and the recipient, so each of them changes the key. The header (version, suite, "
                "kid, sender, recipient, document id, timestamp and E) is serialized canonically and used as the AEAD "
                "associated data. Finally, the sender signs the header and the ciphertext with its Ed25519 key. The "
                "recipient runs the same steps in reverse, but only after the checks of lesson 3 have passed.",
                "Each choice answers a threat. The ephemeral key gives every document its own content key, so no key "
                "and nonce pair is ever reused, and a stolen sender device does not reveal documents sent earlier. "
                "The signature authenticates the sender even to someone who holds the recipient's private key; RFC "
                "9180 recommends such a signature over the encapsulated key and the ciphertext when resistance to "
                "key-compromise impersonation is required. Binding the sender into the key derivation stops an "
                "attacker from stripping the signature and re-signing a captured envelope under their own name, a "
                "known flaw of naive sign-and-encrypt designs. In production, use HPKE (RFC 9180) for the "
                "encryption layer instead of composing X25519, HKDF and AES-GCM by hand.",
            ],
            "example": block(
                "Envelope for \"Quarterly report v3\" (RFC 7748 Section 6.1 keys used as teaching values)",
                "e = 77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a   sender's ephemeral private key",
                "E = 8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a   epk in the header",
                "R = de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f   recipient key ben-v2",
                "X25519(e, R) = 4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742",
                "info = {\"from\":\"ana@harbor.example\",\"kid\":\"ben-v2\",\"suite\":\"X25519-HKDF-SHA256-AES256GCM-Ed25519\",\"to\":\"ben@harbor.example\"}",
                "HKDF-SHA-256(IKM, salt = E ‖ R, info, 44 bytes)",
                "  = 9c84e978b597145d32c6be0d0328c962e8008b9366779e78e62ca19f001c48f99147ba45cf828cebdf8c19f0",
                "key   = 9c84e978b597145d32c6be0d0328c962e8008b9366779e78e62ca19f001c48f9",
                "nonce = 9147ba45cf828cebdf8c19f0",
                "envelope = header 230 bytes + ciphertext 19 + 16 = 35 bytes + signature 64 bytes = 329 bytes",
            ),
            "pitfall": (
                "Signing only the ciphertext and leaving the sender out of the key derivation and associated data. "
                "An attacker can then strip the signature, re-sign the envelope under their own name and claim the "
                "document."
            ),
            "question": question(
                CAP + "-1-q", CAP + "-1",
                "What does the sender's fresh ephemeral X25519 key provide in this design?",
                [
                    "Authentication of the sender to the recipient",
                    "A new content key per document, so no key and nonce pair repeats",
                    "Forward secrecy if the recipient's private key is stolen later",
                    "Proof that the sender cannot deny sending the document",
                ],
                "b",
                "The ephemeral key makes every document's shared secret, and so its key and nonce, unique. It does "
                "not authenticate the sender (the signature does), and it gives no protection once the recipient's "
                "static private key is stolen.",
            ),
            "checks": [
                {"fn": "hash.hkdfSha256",
                 "args": ["4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742",
                          "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"
                          "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f",
                          "7b2266726f6d223a22616e6140686172626f722e6578616d706c65222c226b6964223a2262656e2d7632222c"
                          "227375697465223a225832353531392d484b44462d5348413235362d41455332353647434d2d45643235353139"
                          "222c22746f223a2262656e40686172626f722e6578616d706c65227d",
                          44],
                 "expect": "9c84e978b597145d32c6be0d0328c962e8008b9366779e78e62ca19f001c48f99147ba45cf828cebdf8c19f0"},
            ],
        },
        {
            "id": CAP + "-2",
            "title": "Formal security requirements",
            "paragraphs": [
                "A security requirement is useful only if it names an adversary, a goal and a condition under which "
                "it fails, so that a proof or a test can address it. The formal security course stated such goals as "
                "experiments: the adversary wins if it distinguishes encryptions (IND-CCA2) or forges a signature "
                "(EUF-CMA). For the document exchange, assume a network adversary in the Dolev-Yao sense. It reads, "
                "drops, reorders, replays and modifies every envelope, and it can register its own users in the "
                "directory. It does not control the sender's or the recipient's device or the directory's keys, and "
                "the operating system's random generator works.",
                "Six requirements follow from this model. R1, confidentiality: without the recipient's private key "
                "for the kid, the adversary learns nothing about a document except its length. R2, authenticity and "
                "integrity: the recipient accepts a document only if the named sender signed exactly this header and "
                "ciphertext. R3, binding: an accepted document is bound to its sender, recipient, key id, suite and "
                "document id, so it cannot be re-attributed or forwarded to another recipient. R4, replay: each "
                "sender and document id pair is accepted at most once within the window. R5, downgrade: only "
                "allow-listed versions and suites are accepted. R6, key lifecycle: new documents use the active kid, "
                "old keys only decrypt, and destroying a key ends access to its documents.",
                "Each requirement rests on assumptions that the design document must state: the gap Diffie-Hellman "
                "problem on Curve25519, HKDF as a key derivation function, AES-256-GCM as an AEAD with unique nonces, "
                "the unforgeability of Ed25519 and an authentic directory. Some properties are absent by design. There "
                "is no forward secrecy with respect to the recipient: whoever obtains the private key for ben-v1 can "
                "decrypt every captured document sent to ben-v1, which is why rotation and destruction matter. "
                "Signatures give the recipient evidence that convinces third parties, so the sender cannot plausibly "
                "deny a document, which may or may not be wanted. A proof covers the abstract protocol; the code "
                "still needs the tests of lesson 4.",
            ],
            "example": block(
                "id  requirement                                   adversary can                 mechanism",
                "R1  only ben can read documents for ben-v2         read every envelope           X25519 + HKDF-SHA-256 + AES-256-GCM",
                "R2  accept only what the named sender signed       modify any byte               Ed25519 over header and ciphertext",
                "R3  bind sender, recipient, kid, suite, doc id     re-sign under its own name    info and associated data include them",
                "R4  accept each (from, doc) once in 10 minutes     resend old envelopes          signed doc id and ts, replay cache",
                "R5  accept only v = 1 and the listed suite         rewrite the suite field       allow-list before decryption",
                "R6  ben-v1 decrypt-only, then destroyed            steal an old key              kid in header, key states",
                "",
                "not provided: forward secrecy for the recipient, hiding of sizes and of who talks to whom",
            ),
            "pitfall": (
                "Writing requirements such as \"documents are encrypted securely\". A requirement without an "
                "adversary and a failure condition cannot be proved or tested and hides which keys it depends on."
            ),
            "question": question(
                CAP + "-2-q", CAP + "-2",
                "Which of these is a testable security requirement for the platform?",
                [
                    "The platform uses strong, modern encryption for every document",
                    "The platform protects all documents against every attacker",
                    "Keys are handled carefully and in line with good practice",
                    "A (sender, doc id) pair accepted in the last 10 min is rejected",
                ],
                "d",
                "Only the last statement names a condition that a test can create (deliver the same envelope twice "
                "within 10 minutes) and an outcome it can check. The others name no adversary and no failure "
                "condition.",
            ),
        },
        {
            "id": CAP + "-3",
            "title": "Implementation threat modeling",
            "paragraphs": [
                "Threat modeling asks what can go wrong at each trust boundary before code is written. STRIDE gives "
                "six prompts: spoofing, tampering, repudiation, information disclosure, denial of service and "
                "elevation of privilege. For a cryptographic system, read each one against keys and messages. "
                "Spoofing becomes a forged sender or a substituted directory key: a signature is only as good as the "
                "binding between a name and its public key, so directory entries need authentication, such as "
                "signed entries, a transparency log or fingerprints compared in person. Tampering covers every header "
                "field, the ciphertext and the signature; the recipient verifies the signature first and uses the "
                "header as associated data.",
                "Information disclosure includes more than plaintext. The header reveals who writes to whom, when and "
                "how often, and the ciphertext length reveals the document's length. A header field that carries "
                "SHA-256 of the plaintext is a serious leak: anyone who sees it can confirm a guessed document, and "
                "templated reports have few likely versions. Logs, crash reports and detailed error messages can leak "
                "as well. Denial of service targets the expensive steps, so the recipient enforces size limits and "
                "cheap header rules before verifying signatures, and it bounds the replay cache. Elevation of "
                "privilege usually comes from parser bugs or from trusting a header field, such as a kid that selects "
                "the wrong key.",
                "Three threats specific to cryptography deserve their own rows. Key compromise: list each key, what "
                "its theft allows, and how it is detected and recovered. A stolen Ed25519 key lets the thief sign as "
                "the sender until the directory revokes it; a stolen X25519 key exposes every captured document for "
                "that kid. Replay: a valid envelope stays valid, so the signed document id, the timestamp and the "
                "recipient's cache are what stop a resent copy. Downgrade: an attacker who makes the recipient accept "
                "an older suite gets its weaknesses back, so the suite is signed, checked against an allow-list "
                "before decryption and never negotiated from unauthenticated input.",
            ],
            "example": block(
                "STRIDE  threat                                     control in the design",
                "S       forged sender, substituted directory key   Ed25519 signature; authenticated directory entries",
                "T       edited header, ciphertext or signature     verify the signature first; header as associated data",
                "R       sender denies a document                   signature stored with the document",
                "I       plaintext hash or size in the header       no plaintext hash; optional padding",
                "D       huge envelopes, replay-cache flooding      size limits, cheap checks first, bounded cache",
                "E       kid selects a key it should not            kid looked up only among the recipient's own keys",
                "",
                "why the header must not carry a plaintext hash:",
                "SHA-256(\"Quarterly report v3\") = 149ec59a9f969631e55fca6b5fa6fca67f87d1a6d3f8470997a429816ddf2939",
                "an observer hashes \"Quarterly report v1\" to \"v9\" and finds the match in at most 9 tries",
            ),
            "pitfall": (
                "Putting a hash of the plaintext in the header for integrity. The AEAD tag and the signature already "
                "give integrity, and the hash lets anyone confirm a guessed document."
            ),
            "question": question(
                CAP + "-3-q", CAP + "-3",
                "An attacker changes the kid field in a header from ben-v2 to ben-v1 in transit. Which STRIDE "
                "category is this, and which control detects it?",
                [
                    "Tampering; the signature and the associated data cover the header",
                    "Repudiation; the recipient's audit log records the change",
                    "Information disclosure; padding hides the key id",
                    "Denial of service; rate limiting blocks the attacker",
                ],
                "a",
                "Changing a header field is tampering. The Ed25519 signature covers the exact header bytes, so "
                "verification fails, and the header is also AEAD associated data, so decryption would fail even "
                "without the signature.",
            ),
            "checks": [
                {"fn": "hash.sha256", "args": ["Quarterly report v3"],
                 "expect": "149ec59a9f969631e55fca6b5fa6fca67f87d1a6d3f8470997a429816ddf2939"},
            ],
        },
        {
            "id": CAP + "-4",
            "title": "Security verification and testing",
            "paragraphs": [
                "Verification turns each requirement into evidence. Proofs and models cover the design: a symbolic "
                "model in a tool such as ProVerif or Tamarin checks secrecy and authentication of the abstract "
                "protocol against a Dolev-Yao attacker, and a game-based argument relates R1 and R2 to the "
                "assumptions of lesson 2. The code needs tests. Known-answer tests pin each primitive to published "
                "vectors: RFC 7748 for X25519, RFC 8032 for Ed25519, RFC 5869 for HKDF, published AES-GCM vectors and "
                "RFC 8785 for the canonical encoding. A regression vector built from fixed keys catches unintended "
                "changes to the envelope format.",
                "Most requirements are rejection rules, so most tests are negative tests: each one submits a bad "
                "envelope and asserts the rejection and the check that made it. Flip one bit in the header, the "
                "ciphertext and the signature; re-sign an envelope as another registered user; forward it to a "
                "different recipient; deliver it twice; send a timestamp outside the window; name an old suite; send "
                "an all-zero ephemeral key; and open a document whose key was destroyed. Property tests run round "
                "trips with random documents and sizes, and a fuzzer feeds malformed headers to the parser. The code "
                "review rules and constant-time checks from the earlier courses complete the picture.",
                "Canonical encoding deserves its own tests, because signatures and hashes cover bytes, not meanings. "
                "Two JSON libraries can write the same header with keys in a different order, so the digests differ "
                "and signatures fail to verify; worse, a verifier may check one serialization while the application "
                "uses another. Sign a canonical form such as RFC 8785 (JCS), or sign the exact bytes received and "
                "parse only those bytes. Run every test in continuous integration and record what the tests cannot "
                "show: they demonstrate the rejections they try, not the absence of every flaw, which is why a "
                "limitations report is one of the deliverables.",
            ],
            "example": block(
                "the same object with two key orders gives two different digests",
                "SHA-256('{\"doc\":\"q3-report\",\"kid\":\"ben-v2\"}') = fa7f9d2712d017e1a4143f4cd06ff396f9046b4a903cf8064923b3f2187b4207",
                "SHA-256('{\"kid\":\"ben-v2\",\"doc\":\"q3-report\"}') = 692791c49f808bf0d318947c218e3f57d1114323482b1d54e024c872d0eb111b",
                "canonical form (RFC 8785): {\"doc\":\"q3-report\",\"kid\":\"ben-v2\"}",
                "",
                "negative test                 expected result",
                "header bit flipped            rejected: bad signature",
                "ciphertext bit flipped        rejected: bad signature",
                "re-signed by another user     rejected: decryption failed",
                "sent to another recipient     rejected: addressed to another recipient",
                "delivered twice               rejected: replayed document",
                "old suite in the header       rejected: version or suite not allowed",
                "key ben-v1 destroyed          rejected: unknown or destroyed key",
            ),
            "pitfall": (
                "Testing only that valid envelopes open. Every rejection rule needs a test that submits the bad "
                "input, or a broken check passes unnoticed."
            ),
            "question": question(
                CAP + "-4-q", CAP + "-4",
                "Why are negative tests the core of the test suite for this platform?",
                [
                    "They run faster than known-answer tests on every commit",
                    "A passing set of them proves that the code has no bugs",
                    "Most requirements are rejection rules that only bad input exercises",
                    "They replace published test vectors for the primitives",
                ],
                "c",
                "Requirements such as R2 to R6 say what the recipient must refuse. A test that only opens valid "
                "envelopes never reaches those checks, so a missing or broken check would pass unnoticed.",
            ),
            "checks": [
                {"fn": "hash.sha256", "args": ["{\"doc\":\"q3-report\",\"kid\":\"ben-v2\"}"],
                 "expect": "fa7f9d2712d017e1a4143f4cd06ff396f9046b4a903cf8064923b3f2187b4207"},
                {"fn": "hash.sha256", "args": ["{\"kid\":\"ben-v2\",\"doc\":\"q3-report\"}"],
                 "expect": "692791c49f808bf0d318947c218e3f57d1114323482b1d54e024c872d0eb111b"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Content key and nonce derivation",
            "equation": "key ‖ nonce = HKDF-SHA-256(IKM = X25519(e, R), salt = E ‖ R, info = canonical{from, kid, suite, to}, L = 44)",
            "symbols": "e, E: the sender's ephemeral private and public X25519 keys; R: the recipient's public key for the kid; key: the first 32 bytes; nonce: the last 12 bytes",
            "assumptions": "A fresh ephemeral key for every document, so a key and nonce pair is never reused; the info binds sender, key id, suite and recipient.",
            "example": "With the RFC 7748 Section 6.1 keys, IKM = 4a5d9d5b…1e161742 and the 44 output bytes give key = 9c84e978…001c48f9 and nonce = 9147ba45cf828cebdf8c19f0.",
        },
        {
            "title": "Envelope size",
            "equation": "size = |header| + |plaintext| + 16 + 64",
            "symbols": "|header|: bytes of the canonical header; 16: the AES-GCM tag; 64: the Ed25519 signature",
            "assumptions": "Encryption hides the content, not the length; padding to fixed sizes hides lengths at a cost in bandwidth.",
            "example": "Header 230 bytes and \"Quarterly report v3\" (19 bytes): 230 + 19 + 16 + 64 = 329 bytes.",
        },
        {
            "title": "Replay window and cache size",
            "equation": "accept only if now − W ≤ ts ≤ now + S and (from, doc) is not cached;  cache entries ≤ r · (W + S)",
            "symbols": "ts: signed timestamp; W: replay window; S: allowed clock skew; r: maximum rate of accepted documents",
            "assumptions": "Clocks are roughly synchronized, entries older than W are removed, and document ids are unique per sender.",
            "example": "r = 50 documents per minute, W = 10 minutes, S = 2 minutes: at most 50 · 12 = 600 cache entries.",
        },
    ],
    "lab": {
        "tool": "document-exchange",
        "preset": {"document": "Quarterly report v3", "recipientKeyVersion": 1, "rotate": False, "tamper": "none"},
        "title": "Send, tamper with and rotate a signed, encrypted document",
        "brief": (
            "Send a document from one user to another with an Ed25519 identity, ephemeral X25519, HKDF-SHA-256 and "
            "AES-256-GCM, then tamper with each part of the envelope, rotate the recipient's key and check which "
            "required capabilities the design provides. Keys are fresh on every run and never leave the browser."
        ),
    },
    "steps": [
        "Keep the preset **Document** and **Tamper with** set to none, and press **Run**. Follow the sender's steps (ephemeral key, HKDF-SHA-256, AES-256-GCM, Ed25519 signature) and the recipient's checks in order.",
        "Set **Tamper with** to header, then to ciphertext, then to signature, and press **Run** each time. Note which check rejects the envelope and confirm that no plaintext is shown.",
        "Set **Tamper with** to sender-key and press **Run**. Explain why an envelope that does not verify under the sender's published identity key is refused.",
        "Set **Tamper with** back to none, turn on **Rotate the recipient key** and press **Run**. Read which recipient key version the new envelope uses and find the state of version 1, which is now decrypt-only.",
        "Switch **Recipient key version** between 1 and 2 and press **Run**, then press **Export** and check that the exported run holds public keys and results but no private key material.",
    ],
    "expected": (
        "With the preset, the recipient verifies the Ed25519 signature over the header and ciphertext, derives the "
        "same key with X25519 and HKDF-SHA-256, and decrypts \"Quarterly report v3\" with AES-256-GCM. Keys are "
        "fresh on every run, so the hex values change from run to run while the outcome stays the same."
    ),
    "challenge": {
        "task": (
            "Build a secure document exchange platform for the fictional firm Harbor Analytics: users have "
            "public-key identities, documents are signed and encrypted to one recipient with authenticated "
            "encryption and derived keys, recipient keys rotate, and every received document is verified before it "
            "is shown. Submit the six deliverables below. The lab and the course's companion are reference designs "
            "to learn from, not code to ship without review."
        ),
        "acceptance": [
            "Architecture diagram: users, the key directory and how its entries are authenticated, the sender and recipient applications, storage, and every trust boundary, with the envelope fields and the order of operations on both sides.",
            "Threat model: a STRIDE-style table covering forged senders, substituted directory keys, tampering, replay, downgrade, metadata leaks (sizes, who talks to whom, no plaintext hash), theft of each key type and denial of service, each with a control or an accepted risk.",
            "Cryptographic design document: algorithms and parameters (Ed25519, X25519, HKDF-SHA-256 with its exact salt and info, AES-256-GCM and its nonce), the canonical header encoding, what the signature covers, key rotation and destruction, and requirements R1 to R6 with their assumptions.",
            "Source code: a maintained library (Web Crypto, pyca/cryptography, libsodium or an HPKE implementation), no custom primitives and no hard-coded keys, keys loaded from a key store, fail-closed error handling, and a code review that reports no findings.",
            "Automated tests run in CI: known-answer tests (RFC 7748, RFC 8032, RFC 5869, RFC 8785), round trips, one negative test per requirement (tampered header, ciphertext and signature, another user's key, forwarding, replay, downgrade, invalid point) and rotation tests including a destroyed key.",
            "Security limitations report: what the design does not protect (no forward secrecy against recipient key theft, metadata and sizes, compromised endpoints, trust in the directory, future quantum attacks on X25519 and Ed25519) and a plan for each, such as rotation periods and a move to hybrid ML-KEM keys.",
        ],
    },
    "practice": [
        question(
            CAP + "-p1", CAP + "-3",
            "A developer adds a header field with SHA-256 of the plaintext so that recipients can check integrity. "
            "What is the main problem?",
            [
                "SHA-256 is too slow for large documents",
                "The field makes the header longer than the signature",
                "Anyone who sees the header can confirm a guessed document",
                "SHA-256 collisions let an attacker swap two documents",
            ],
            "c",
            "Many documents are predictable, such as numbered versions of a report. An observer hashes each guess "
            "and compares it with the header. Integrity is already provided by the AEAD tag and the signature, so "
            "the field only leaks.",
        ),
        question(
            CAP + "-p2", CAP + "-2",
            "An attacker steals the recipient's X25519 private key for kid ben-v1. Which documents are exposed?",
            [
                "Every captured document that was encrypted to ben-v1",
                "Only documents sent to ben-v1 after the theft",
                "None, because each document used an ephemeral sender key",
                "Every document that the sender has ever signed",
            ],
            "a",
            "Ephemeral-static Diffie-Hellman gives no forward secrecy with respect to the recipient: the static "
            "key and the epk in each header recompute every content key for that kid. Rotation and destruction "
            "limit how many documents one key exposes.",
        ),
        question(
            CAP + "-p3", CAP + "-1",
            "Why does the HKDF info include the sender's identity?",
            [
                "To make the HKDF output long enough for AES-256",
                "Because HKDF rejects an empty info parameter",
                "So that the recipient can skip signature verification",
                "So that an envelope re-signed under another name fails to decrypt",
            ],
            "d",
            "If an attacker replaces the sender field and signs with their own key, the recipient derives the key "
            "with the attacker's name, gets a different key and the AEAD check fails. The signature is still "
            "verified; the binding closes the re-signing gap.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            question(
                CAP + "-e1", CAP + "-3",
                "Which mechanism stops an attacker from delivering yesterday's valid envelope again?",
                [
                    "The AES-GCM authentication tag on the ciphertext",
                    "A signed doc id and timestamp checked against a cache",
                    "The Ed25519 signature over the header and ciphertext",
                    "Rotating the sender's Ed25519 signing key every day",
                ],
                "b",
                "A replayed envelope is byte for byte valid, so the tag and the signature both verify. Only the signed "
                "document id and timestamp, checked against the window and the recipient's cache, detect the repeat.",
            ),
            question(
                CAP + "-e2", CAP + "-4",
                "Which test demonstrates the downgrade requirement R5?",
                [
                    "A round trip with the default suite and a random document",
                    "A measurement of signature verification time per envelope",
                    "Encrypting the same document twice and comparing the outputs",
                    "A signed envelope naming an old suite, rejected before decryption",
                ],
                "d",
                "R5 says that only allow-listed versions and suites are accepted. Only a test that presents a "
                "different suite, correctly signed so that it reaches the check, shows that the allow-list is "
                "enforced.",
            ),
            question(
                CAP + "-e3", CAP + "-2",
                "An attacker who holds the recipient's private key wants to send the recipient a document that appears "
                "to come from Ana. Why does this design stop it?",
                [
                    "Acceptance needs Ana's signature, not just the key exchange",
                    "X25519 private keys cannot be used to encrypt any documents",
                    "AES-256-GCM detects that the attacker is not really Ana",
                    "The recipient's X25519 key is rotated after every document",
                ],
                "a",
                "This is key-compromise impersonation. With only Diffie-Hellman authentication, the recipient's key "
                "would be enough to fake a sender. Here acceptance requires an Ed25519 signature under Ana's identity "
                "key, which the attacker does not have.",
            ),
            question(
                CAP + "-e4", CAP + "-1",
                "Why does the course recommend HPKE (RFC 9180) for the encryption layer in production?",
                [
                    "HPKE is the only scheme that works with Ed25519 identity keys",
                    "HPKE removes the need for any signature by the sender",
                    "It fixes how the KEM, key schedule and AEAD fit together",
                    "HPKE encrypts large documents faster than AES-256-GCM does",
                ],
                "c",
                "HPKE specifies how the key encapsulation, key schedule and AEAD fit together, binds the public keys "
                "into the key schedule and comes with analysis and test vectors. It provides no replay or downgrade "
                "protection, which the application still adds.",
            ),
            question(
                CAP + "-e5", CAP + "-4",
                "Two services sign JSON headers serialized by their own libraries, and some signatures fail to "
                "verify. What is the fix?",
                [
                    "Switch from Ed25519 to RSA signatures",
                    "Sign a canonical form such as RFC 8785 JCS",
                    "Compare the signatures with == instead",
                    "Remove all spaces from the JSON with a regular expression",
                ],
                "b",
                "The libraries write keys in different orders, so the signed bytes differ. A canonical form makes "
                "every party produce the same bytes; a regular expression cannot reorder keys, and the algorithm is "
                "not the cause.",
            ),
        ],
    },
    "sources": [
        {"title": "RFC 9180: Hybrid Public Key Encryption", "url": "https://www.rfc-editor.org/rfc/rfc9180"},
        {"title": "RFC 7748: Elliptic Curves for Security (X25519 and X448)", "url": "https://www.rfc-editor.org/rfc/rfc7748"},
        {"title": "RFC 8032: Edwards-Curve Digital Signature Algorithm (EdDSA)", "url": "https://www.rfc-editor.org/rfc/rfc8032"},
        {"title": "RFC 5869: HMAC-based Extract-and-Expand Key Derivation Function (HKDF)", "url": "https://www.rfc-editor.org/rfc/rfc5869"},
        {"title": "RFC 8785: JSON Canonicalization Scheme (JCS)", "url": "https://www.rfc-editor.org/rfc/rfc8785"},
    ],
}


COURSES = [TLS_COURSE, SIDE_CHANNEL_COURSE, IMPLEMENTATION_COURSE, CAPSTONE_COURSE]
