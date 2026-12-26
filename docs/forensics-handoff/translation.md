# Translation: not started, comes last

The owner decided on 2026-12-25 that translation starts only when everything else works. Every change of an English sentence removes its translation, so an early start costs work twice.

There are two separate jobs.

## 1. Interface texts in five languages

Files: `frontend/src/i18n/locales/{id,es,ja,ru,zh-CN}.json`. Keys are the English texts; every file has the same keys. The rules are in `docs/CONTRACTS.md` §38: placeholders such as `{name}` stay unchanged, and code, file names and commands stay English.

About 2,050 different texts (14,200 English words) are missing in each language today. New cases, guides and exercises add their titles and summaries. Three tests list them, with overlaps:

| Test | Missing today | What it covers |
| --- | --- | --- |
| `src/i18n/sourceStrings.test.js` | 1,406 | texts inside `t('…')` |
| `src/features/forensics/strings.test.js` | 1,767 | texts that reach `t()` through a variable: titles, summaries, findings, engine tables |
| `vite-locales.test.js` | 141 | titles and descriptions of pages |

Print them with `cd frontend && npx vitest run src/i18n/sourceStrings.test.js src/features/forensics/strings.test.js vite-locales.test.js`. `node docs/forensics-handoff/tools/list_ui_strings.mjs called` lists the first group with file names.

**Texts that no test finds.** Check these by eye:

- `PCAP capture` and `PCAPNG capture` (they reach the page through `t(value.title)`)
- the lower-case texts in `CAUSES` in `frontend/src/engine/forensics/formats/firmware-uart.js`
- `CHANGES` in `frontend/src/features/forensics/lab/viewers/FirmwareView.jsx`
- `node docs/forensics-handoff/tools/list_ui_strings.mjs other` lists other texts with a capital letter that are not inside `t()`

## 2. Indonesian bodies

Courses, cases, tool guides and exercises get an Indonesian overlay in `content/digital-forensics/id/`. The other languages show the English body and say so. The rules, the work flow and the glossary are in `scripts/forensics_courses/TRANSLATION.md`: read it completely first.

| Unit | Units today | Texts | English words |
| --- | --- | --- | --- |
| `courses/…` | 52 | 9,051 | 247,900 |
| `cases/…` | 12 of 46 | 2,063 | 33,800 |
| `tools/…` | 1 of 12 | 36 | 970 |
| `python/…` | 1 of 11 | 15 | 250 |

```
python3 scripts/forensics_i18n.py                              # coverage per unit
python3 scripts/forensics_i18n.py export DIR courses/browser-forensics
python3 scripts/forensics_i18n.py import DIR/courses__browser-forensics.id.json
python3 scripts/forensics_i18n.py --check courses/browser-forensics
```

`DIR` is a folder outside the repository. The import prints every number that lost a reference, a code, a number, a placeholder or a line, and does not merge it until it is right.

Order: beginner courses with their cases first, then level by level. Several people or agents can work at the same time, one unit each. Collect new terms in the glossary of `TRANSLATION.md`, so that all units use the same words.

Do not use a translation service or a script for the bodies, and do not send the texts to an outside service.

## Done when

`python3 scripts/forensics_i18n.py --check` says "Indonesian overlays complete", the three tests above pass, and `make check` is green for the first time since the academy exists.
