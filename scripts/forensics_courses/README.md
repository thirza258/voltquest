# Writing a forensics course

One module per course: `courses/df_NNN.py` exports `COURSE = course("DF-NNN", ...)`. `courses/df_101.py` is the model.
Identity, order, prerequisites, filters, evidence pack and challenge case are in `track.py`; do not repeat or change them.
The guided laboratory is written with the evidence pack (`scripts/forensics_cases/cases/lab_*.py`) and joined by the
generator, so a course module does not describe lab steps or lab answers.

    python3 scripts/generate_forensics_json.py --check --only DF-201 DF-202

lists every problem at once. "evidence pack ... does not exist yet" and "challenge case ... does not exist yet" are expected until
the packs are built; everything else has to be fixed.

## Structure (checked)

| Part | Rule |
| --- | --- |
| summary | 120-260 characters, what the learner will be able to do |
| objectives | 3-5, each starts with a verb and can be checked |
| lessons | 4; each 2-4 paragraphs of 50-170 words, at least 180 words together, one worked example, one pitfall, one checkpoint question |
| diagrams | at least one per course: `layout`, `flow`, `timeline` or `tree`, with an alt text that says what it shows |
| artifacts | 4-9: where it lives, what it shows, what limits it |
| case note | 60-220 words about a documented real event or published study, one https source that states every fact used |
| challenge | how to work on the course's challenge case without a guide, 3-6 acceptance items |
| questions | 4 checkpoints + 3 practice + 5 exam; the exam covers all four lessons |
| sources | 2-7 https links, primary documentation first |

The four lessons together cover: what the source is, how it works inside (structures, fields, offsets, life cycle), which artifacts it
leaves and how to interpret them, and how the interpretation goes wrong. Every "main topic" in `track.py` has to be taught, not just named.

## Content

- Teach something concrete in every paragraph: a field name, a unit, an offset, a default, a command output, a decision rule. Beginner
  courses explain every term when it first appears. Advanced and expert courses go down to records, bytes and algorithms.
- Worked examples use the lesson's idea on real-looking data (a log line, a structure, a calculation with numbers that add up). Check the
  arithmetic, every time conversion and every hex value with a script. Lines have at most 110 characters.
- State versions when behaviour depends on them ("Windows 10 1709 and later", "SQLite 3.x default").
- Say what an artifact cannot show. The academy teaches against overclaiming; so must the text. Never write that something is always recoverable,
  proves who did it, or is certain.
- No instructions for attacking, evading or damaging systems. Describe adversary behaviour only as far as an examiner needs to recognise its traces.
- Fictional people and organisations, RFC 5737 (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24) or private addresses, `.example`, `.test` or
  `.invalid` domains.
- Do not describe VoltQuest's workbench beyond general terms such as "in the lab". Describe professional tools from their documentation.

## Facts

- Check every technical claim that you are not certain of against primary documentation (vendor documentation, format specifications, RFCs,
  SQLite, ext4 and Volatility documentation, NIST and SWGDE documents). If you cannot confirm it, leave it out.
- The case note: open the source and use only facts that it states. No facts from memory. Choose technical incidents, tool-testing results or
  published research; avoid violent crime, private individuals and current politics. Name a person only when the source is their own publication.
- Every URL has to open: `curl -sIL -m 20 -A "Mozilla/5.0" URL` (some sites need GET instead of HEAD). Do not send any project details to other sites.

## Questions

- `q(prompt, correct, [three wrong options], why, lesson, covers=...)`. The generator places the options, so never mention a letter or position.
- Ask for judgement on a small situation, not for trivia. Wrong options are mistakes that people really make, similar in length and style to the
  correct one. The correct option may be the longest in at most 5 of the 12 questions (checked).
- `why` explains the correct answer and why the tempting wrong one fails.
- `covers` marks questions that test one of the PRD's correctness rules (`meta.CORRECTNESS`). Use it when the question really tests the rule.

## Language

Plain international English for readers whose first language is another one, and for later translation: short sentences, active voice, one idea
per sentence, the same word for the same thing. British or American spelling is fine if it is consistent within the course. No marketing words,
no jokes that need cultural knowledge, no dashes as punctuation between clauses, no "not only ... but also", no lists of three for rhythm, no
emoji. Write "you" for the learner. Do not address the learner with praise.
