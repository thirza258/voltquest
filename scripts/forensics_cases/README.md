# Writing evidence packs and investigations

One module in `cases/` builds one case: the evidence bytes, the brief, the questions, the ground truth and the proofs that tie
them together. `docs/DIGITAL_FORENSICS.md` §4.1, §5, §7 and §11 are binding; this file says how to work with them.

```
python3 scripts/forensics_cases/build.py my-case                                   build one case (and the index)
python3 scripts/forensics_cases/build.py --check                                   compare with the committed files
cd frontend && VQ_CASE=my-case npx vitest run src/engine/forensics/cases.test.js   prove it from the packed bytes
```

`cases/missing_document.py` is the model for a mission, `cases/lab_file_room.py` for a guided lab. `lib/case.py` is the
framework; its docstrings describe every method.

## The world of a case

1. Invent the events first, minute by minute, in UTC. Then let every writer record the same events in its own format, clock and
   level of detail. Never write two sources that tell the story independently: they will contradict each other by accident.
2. Everything is fictional and synthetic: people, organisations, hosts, accounts. Addresses come from RFC 5737
   (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24), RFC 3849 or private ranges; domains end in `.example`, `.test` or `.invalid`.
   No real credentials, no working malicious code, no EICAR string, no real personal data. AWS keys only in the documented example form.
3. Add ordinary noise. A learner has to select: a log with only relevant lines teaches nothing. Noise must be plausible and must
   not create a second solution.
4. Builds are deterministic: no clock, no random module without a fixed seed, no dictionary order that depends on a set.
5. Keep a pack below about 500 KB. Compressible images can be larger inside; anything above 2 MB packed needs a reason.

## Evidence

- Real formats through the writers in `lib/`. A text log or CSV is fine when a real system would produce one.
- The acquisition record matters: method, tool, time, person, notes. Notes say what a careful colleague would write down (clock
  difference, what was not collected), never the solution.
- Local-time sources need `case.clock(...)`. The note tells the learner where the offset comes from. Give the offset in words of the
  source ("server time zone Asia/Jakarta"), not as a finished instruction, from intermediate level on.
- A wrong recorded hash (`recorded=`) is allowed where the case is about integrity. Then the reflection explains what an examiner does.

## Questions, statements and proofs

- Every typed answer has a proof: an engine query on the evidence that yields it. A proof that only shows that a file exists does not
  prove an answer. For answers that need a calculation, prove the inputs and let `why` show the calculation.
- Accept every correct way to write an answer (path with and without the leading slash, reference, name in the original case).
- A question asks for one thing. It names the artifact or the event, not the panel or the field that holds the answer; that is the hint's job.
- Hints help with the method and do not contain the answer. `why` explains what the answer means and where it stops.
- Statements (`claim`) are the heart of a mission: at least one confirmed, one contradicted, one inconclusive that sounds true, and usually
  one supported. Write them the way a client, a manager or a lawyer would say them. Prefer statements whose wording decides the
  classification ("the account downloaded" against "Rina downloaded").
- The reference solution must score 100, opening everything must fail, and every penalty must lower the score; the test checks that.
- `key` marks the artifacts a good report cites. `acceptable` lists everything else that is reasonably relevant, so that a careful learner
  loses no points. Think of it from the learner's side and be generous.
- Procedures name operations that a good examination needs for this case. Do not demand one tool where another gives the same result.

## Missions

- The brief gives the situation, the people, the authority to examine and the questions. It gives no method and no hint that a
  source is unreliable. Guide steps stay on the level of an examiner's checklist.
- Build in at least one trap that a real case has: a second innocent explanation, a clock that is wrong, a renamed file, a shared account, a
  gap in a log, a copied time, an address behind NAT. The `reflect` section names it.
- At least one of the correctness rules (`CORRECTNESS` in `scripts/forensics_courses/meta.py`) decides a statement.
- Beginner: 4 to 6 evidence items at most, one clear line of reasoning. Expert: several systems, conflicting evidence, and at least one
  question that the evidence cannot answer.

## Guided labs

- A lab pack serves several courses. Each course gets one `exercise` with its own title, goal, tasks, guide steps, expected result and
  reflection. Read the course module first and practise its lessons, with the terms and tools it uses.
- Each exercise has three to seven typed questions, at least one `action` and two or more guide steps, in the order of the work.
- Actions are done in the workbench and checked from the learner's record: verify, copy, custody entries, clock, bookmarks, timeline events,
  notes, a finding, report sections. Use them where a real examiner would do them, not as decoration.
- `expected` says what a learner should have seen; `reflection` asks what stays open. The page shows both only as text, so no spoiler
  belongs into `goal`.
- `local` lists commands that repeat the exercise with real tools on the downloaded pack. Run what you can and pass `tested="tool version"`.
  For everything else take the syntax from the tool's documentation and leave `tested` empty; the page then says so.

## Words

Plain English for readers whose first language is not English: short sentences, one term per thing, no idioms, no jokes about
people. Write times with a zone. Do not name a person where the evidence names an account. All text is translated later, so avoid
sentences that only work in English.
