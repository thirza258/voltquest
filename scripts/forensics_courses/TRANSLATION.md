# Indonesian texts of the digital forensics academy: rules and glossary

The academy teaches digital forensics with synthetic evidence in the browser. Course, case, tool and exercise bodies
are English; you write their Indonesian version. Readers are Indonesian students and professionals. Many of them read this because the English is a hurdle, so the
Indonesian text has to be correct, natural and precise. It is a translation by a specialist, not a word-for-word copy.

## Work flow (per unit, for example `courses/browser-forensics`)

1. `python3 scripts/forensics_i18n.py export <your scratch folder> <unit>` writes `<kind>__<id>.en.json`: `{"1": "English text", "2": ...}` in reading order.
2. Read the whole file first, so that you know the story, the terms and which answer option is right. Then write `<kind>__<id>.id.json` with the same numbers in the same folder. Use the
   Write tool. Translate every number. For a long unit write two or three files with parts of the numbers, each named `<kind>__<id>.id.json` in a different sub-folder (part1/, part2/).
3. `python3 scripts/forensics_i18n.py import <files>` checks and merges them into `content/digital-forensics/id/<unit>.json` and prints what a translation lost. Correct those numbers, write
   only them to a new file, and import again until nothing is printed.
4. `python3 scripts/forensics_i18n.py --check <unit>` must say "Indonesian overlays complete".
5. Read the finished Indonesian text once as a learner: is it natural, does every explanation still fit its question, is the right option still the only right one, does no option stand out
   because of its length or wording?

Do the work yourself. No machine translation service, no script that translates. Never send texts to an outside service.

## Rules

- Address the reader with "Anda". Active, short sentences. Neutral, professional tone, no slang, no "kamu", no filler ("tentunya", "pada dasarnya").
- Meaning before form. Keep every condition, negation and degree of certainty: "can", "may", "normally", "does not show" decide whether a statement is right.
  "shows" = "menunjukkan", "supports" = "mendukung", "proves" = "membuktikan"; never make one stronger or weaker.
- Never translate: evidence references (EV-003#L11), course and case codes, file names, paths, commands, options, code, field, table, column, key, attribute, function and event names, record text quoted from
  evidence, log lines, hashes, product and tool names, protocol names, names of people and organisations, and English titles of publications. Numbers, units, dates and times keep their form
  (1,024 stays 1,024; 2.5 stays 2.5; "14 September 2026" becomes "14 September 2026"; month names are Indonesian in prose: Mei, Agustus, Oktober, Desember).
- Examples in monospaced blocks: keep every line, line break, column position as far as possible and all code, values and quoted evidence. Translate only labels and explaining words. The number of lines must stay the same.
- Answer options: same style and similar length for all options of a question.
- UI names of the workbench in Indonesian, as below. Titles of lessons and sections: normal sentence case.
- Do not add, shorten, explain or correct content. If you think an English sentence is wrong, translate it as it is and report it.

## Terms (use them the same way everywhere)

| English | Indonesian |
| --- | --- |
| digital forensics / forensic examiner / examiner / investigator | forensik digital / pemeriksa forensik / pemeriksa / penyelidik |
| evidence / evidence item / evidence pack | bukti / item bukti / paket bukti |
| original / working copy / derived file | asli (bukti asli) / salinan kerja / file turunan |
| chain of custody / custody log / custody entry | rantai penjagaan (first use per unit: "rantai penjagaan (chain of custody)") / log penjagaan / entri penjagaan |
| acquisition / acquisition record / to acquire | akuisisi / catatan akuisisi / mengakuisisi |
| integrity / to verify / mismatch | integritas / memverifikasi / ketidakcocokan |
| hash value / hash / fingerprint | nilai hash / hash / sidik jari digital |
| file, folder, browser, log, metadata, cluster, inode, offset, hex, malware, backup, snapshot, cache, cookie, token, container, pod, node, server, client, host, thread, handle, hive, registry, entry point, write blocker, carving, sandbox, firmware, bootloader | unchanged |
| disk image / memory image / to image a disk | image disk / image memori / membuat image disk |
| sector / partition / volume / filesystem | sektor / partisi / volume / sistem file |
| unallocated space / slack space | ruang tak teralokasi (unallocated space) / ruang slack |
| deleted / recovered / overwritten / fragmented | terhapus or dihapus (by someone) / dipulihkan / tertimpa / terfragmentasi |
| timestamp / time zone / clock drift / clock skew | stempel waktu / zona waktu / pergeseran jam (drift) / selisih jam |
| timeline / event (something that happened) / event (Windows event 4624) | linimasa / peristiwa / event |
| record (database row, log entry, MFT record) | rekaman for logs and databases ("rekaman log"), "record MFT" for the structure |
| artifact | artefak |
| finding / statement or claim / conclusion | temuan / pernyataan / kesimpulan |
| confirmed / supported / inconclusive / contradicted | terkonfirmasi / didukung / tidak konklusif / terbantahkan |
| confidence (low, medium, high) | tingkat keyakinan (rendah, sedang, tinggi) |
| limitation / alternative explanation / hypothesis | keterbatasan / penjelasan alternatif / hipotesis |
| account / login or sign-in / session / password / permission / privilege | akun / login / sesi / kata sandi / izin / hak istimewa |
| process / parent process / service / scheduled task | proses / proses induk / layanan (service) / tugas terjadwal |
| packet / packet capture / flow / stream | paket / tangkapan paket / aliran (flow) / stream |
| header (mail, file) / attachment / relay | header / lampiran / relay |
| query / table / row / column / write-ahead log | kueri / tabel / baris / kolom / write-ahead log |
| report / report section / reviewer / peer review | laporan / bagian laporan / peninjau / tinjauan sejawat |
| guided lab / investigation / challenge / exam / lesson / course | laboratorium terpandu / investigasi / tantangan / ujian / pelajaran / kursus |
| synthetic, fictional | sintetis, fiktif |

Workbench names: Evidence register = Register bukti; Hash utility = Utilitas hash; Timeline = Linimasa; Decoder = Dekoder; Notes and findings = Catatan dan temuan; Report = Laporan; Overview = Ikhtisar; Records = Rekaman;
Hex = Heks; Strings = String; Text = Teks; Metadata = Metadata; Questions = Pertanyaan; Bookmarks = Penanda; Evidence tree = Pohon bukti; working copy button = Buat salinan kerja.

## Report

Per unit: number of texts, result of `--check`. Then: terms you had to decide yourself (English → Indonesian), sentences you find wrong or unclear in English (unit, number, why), and nothing else.
Work only in `content/digital-forensics/id/` (through the import command) and in a scratch folder outside the repository. Do not commit, do not touch other files.
