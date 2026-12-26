"""DF-110 Forensic Documentation & Reporting. Running example: two files of an air quality station. The files are teaching data that were built for
this course; hash values and command output were captured from them on macOS 26."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q, tree

COURSE = course(
    "DF-110",
    summary="Write findings that a reader can check, give evidence references that lead to the record, make each step reproducible, order the report for its readers, word uncertainty precisely and pass a peer review before release.",
    objectives=[
        "Write a finding with statement, evidence reference, method, interpretation and limitation.",
        "Document a step so that another examiner gets the same result from the same data.",
        "Build a report whose summary, findings and conclusions support each other.",
        "Replace vague or exaggerated wording by statements that name what is uncertain.",
        "Review a draft before release and handle a correction after release.",
    ],
    lessons=[
        lesson(
            "Findings and evidence references",
            [
                "A finding is a statement about the evidence that helps to answer the question and that a reader can check. It has five parts: what was found, where it was found, how it was found, what you conclude from it, and what limits it. Write one statement in each finding. 'The data look wrong and the server was neglected' mixes two statements, and a reader who doubts the second one will doubt the first as well. The title names the result and not a judgement. 'The public file differs from the station file in 14 values' says more than 'Suspicious data', and it stays true if your interpretation changes later.",
                "An evidence reference leads another examiner to the same record without a question to you. For a file, give the item number, the path and the SHA-256 value. For a log entry, add the line number or the record identifier, and quote the line. For a database, name the table and the key of the row. For a disk image, give the partition and the offset, which is the distance from its start, or the inode number, under which file systems such as ext4 keep the record of a file. Write a time as it was recorded, with date and zone. 'See server log, afternoon' is not a reference. A screenshot is only an illustration: it shows what your tool displayed, and the reader can neither search it nor calculate the hash of the record behind it.",
                "Digital records describe what programs and accounts did. Keep four levels apart: the record, the action, the person and the motive. 'The job clean-up replaced 14 values' describes an action. 'The operator changed the values' names a person. 'The operator hid the dust' adds a motive. Each step needs its own evidence, and logs rarely hold any for the last two. Choose verbs that carry no motive, such as copied, renamed, replaced or deleted. Words such as stole, leaked, manipulated or hid contain a judgement that is not yours to make.",
                "Report what speaks against the expectation too. SWGDE asks examiners to keep the client informed about conflicting information and about information that clears somebody. If one source contradicts your main finding, write a finding about it with the same five parts. An empty search also belongs in the report if the question asked for it. State which source you searched, for which period and with which filter, and whether this source would have recorded the event. Without these details the reader cannot tell a real result from a search that did not work.",
            ],
            example="""
Weak
  "The data were manipulated in the afternoon, see server log."

A finding that can be checked
  F-1         The public file differs from the station file in 14 of 1,440 values.
  Evidence    E-01 station.csv, lines 847 to 860
              SHA-256 e41196c0048bf1cd777bcf5cedd118be531e85aa24426a79aa9eb3940a71f2fd
              E-03 public.csv, lines 847 to 860
              SHA-256 e32a9e814f8be261ac7820e1c694697c1bd522aa980a502d9ab556caecd7952c
  Period      2026-08-11 14:05 to 14:18 (UTC+07:00)
  Method      Comparison of all lines with diff, appendix B, step 2
  Result      Station file: 212 to 264. Public file: 45 in each of the 14 lines.
  Conclusion  The published values are not those of the station file.
  Limitation  The comparison shows a difference. It does not show which file was changed, when or
              through whom.""",
            pitfall="Do not copy a whole log into the report and leave the search to the reader. Quote the lines that carry the finding, and refer to the complete file for everything else.",
            check=q("Which reference lets a second examiner find the record without asking you?",
                    "E-02 export.log, line 2280, SHA-256 of the file in appendix A",
                    ["The export log of the server, entries of the afternoon of 11 August", "Screenshot 7 in the appendix, where the line is marked in red", "E-02 export.log, the last entry before the values changed"],
                    "Item, position and hash value lead to one line in one version of the file. A period of several hours holds many entries. A screenshot does not lead to the record, and 'the last entry before the change' already depends on your interpretation.", 1),
        ),
        lesson(
            "Reproducibility: a reader can repeat your work",
            [
                "A result is reproducible if another examiner who uses the same data and the same method gets the same result. SWGDE names this as a purpose of documentation: it lets other people reproduce the process and the results. For each step, write down the input with its hash value, the tool with its version, the settings, the exact command or filter, and the output. The output should contain something that can be compared, for example a count, a list or a hash value. 'We analysed the log with standard software' cannot be repeated. 'grep -n job=clean-up export.log, one match, line 2280' can.",
                "Two runs can differ although nobody made a mistake. Many viewers show times in the zone of the computer, so a filter for one day selects other entries in another country. A new version of a tool may read more record types than the old one. The order of a sorted list depends on the language setting. A choice by hand, for example to leave out entries that look irrelevant, differs from person to person. Note the zone and the version, and replace a choice by a rule that you write down. If a step cannot be repeated, such as a photograph of a running screen, say so and describe the conditions.",
                "Numbers and hash values must reach the report without typing. Copy them from the output of the tool. When the layout is finished, search the final PDF for the value from the tool, because a line break or an automatic correction can still damage it. Then check that the numbers agree with each other. The parts add up to the total, and the same count stands in the summary, in the finding and in the appendix. An extract or a converted table that you made yourself is a derived file. It gets its own hash value and a note about the item and the command it came from.",
                "The report of a tool is not your report. SWGDE treats it as supporting documentation that can go into an appendix, since it typically does not document the full scope of the examination. A program shows only the artifacts it supports, and it can contain errors. Confirm a decisive result in a second way: read the raw record at the stated position, or use a tool that was written independently. The program Autopsy and the command fls both list the files of a disk image, but they are not independent: Autopsy uses The Sleuth Kit, and fls is a part of it. Report both results, also when they differ.",
            ],
            example="""
Appendix B, steps 1 to 4. macOS 26, shasum 6.02, Apple diff, BSD grep 2.6.0. Times in the files: UTC+07:00.

1  $ shasum -a 256 export.log
   c33150701a62c1af8491057d26f4479d656423d6747dc015c581c4a61aa7462c  export.log
2  $ diff station.csv public.csv | head -2
   847,860c847,860
   < 2026-08-11 14:05,260
   (lines 847 to 860 differ, and < marks a line of the first file)
   $ diff station.csv public.csv | grep -c '^<'
   14
3  $ diff station.csv public.csv | grep '^>' | cut -d , -f 2 | sort | uniq -c
     14 45
4  $ grep -n 'job=clean-up' export.log
   2280:2026-08-11 14:20:03 job=clean-up station=S7 rule=hold-last limit=200 replaced=14

Checks  1,441 lines - 1 heading = 1,440 values. 860 - 847 + 1 = 14 lines.
        14 changed lines (step 2) = 14 equal values (step 3) = replaced=14 in the log (step 4)""",
            pitfall="One wrong digit in a hash value makes an item doubtful, because the reader cannot see whether the report or the evidence is wrong. Never type such a value by hand, and check the released document once more.",
            check=q("You report 37 log entries for 11 August. A colleague uses the same viewer version on a file with the same hash, sets the filter to 11 August and counts 31. What do you compare first?",
                    "The time zone that each of the two viewers uses",
                    ["The size of the two files, because one may be incomplete", "The order of the entries, because sorting can hide some of them", "The user names of the two computers that ran the viewer"],
                    "Equal hash values mean equal files, so size and content cannot differ. A filter for a day begins and ends at midnight of the zone in use, and entries near midnight fall into another day. Sorting changes the order and not the number.", 2),
        ),
        lesson(
            "Report structure",
            [
                "Several readers use the same report. The client reads the first page, a lawyer looks for the basis of a single sentence, and another examiner wants to repeat a step. The report structure helps all of them when the answer comes first, the findings follow and the technical material stands at the end. SWGDE has published minimum elements. Among them are a title, the examining organisation, a case identifier, page numbers with the total, and the date. The request follows with its purpose and authority, then the items with a unique identification, the results and the basis of each opinion. The report also says what happened to the items afterwards, and it carries the name and signature of the person who authorised it.",
                "The summary repeats the question and answers it in a few sentences, each with its degree of certainty. Write it last, and compare every sentence with the findings. Some readers stop after the summary, so a limitation that changes the meaning has to stand there as well. The summary may not be stronger than the findings behind it. If chapter 5 says that an edit by hand cannot be excluded, the summary has to mention this open point instead of presenting the automatic rule as a fact.",
                "Keep findings and conclusions in separate chapters. A finding holds what you observed and what a second examiner would observe too. A conclusion holds what you think it means. Write the numbers of the findings behind each conclusion, for example C-1, based on F-1, F-2 and F-3. This rule shows gaps quickly. A conclusion without a number has no basis in the report. A finding that no conclusion mentions is either unnecessary or a contradiction that you have not discussed yet.",
                "Write for a reader who does not know the technology. Explain an abbreviation when it appears for the first time. Use one name for one thing: if item E-02 is the export server on page 2, it must not become the web host on page 4. Give every time with date and zone, and state in the method chapter which zone the report uses. Put long tables into an appendix, and quote in the text the few lines that a finding needs. Personal data that have nothing to do with the question stay out of the report and out of its appendices.",
            ],
            example="""
EXAMINATION REPORT 2026-031, version 1.0                 20 August 2026                 page 1 of 6
Example Forensics Laboratory, examiner NW

1 Summary      Question: why does the public file of 11 August 2026 show lower dust values than the station?
               Answer: 14 of 1,440 values differ, from 14:05 to 14:18 (UTC+07:00). The findings support an
               automatic replacement by the job clean-up. An edit by hand cannot be excluded.
               Who created the rule, and why, could not be examined.
2 Request      City environment office, 13 August 2026: compare the files and explain differences
3 Items        E-01 station.csv, E-02 export.log, E-03 public.csv, received 13 August by courier
4 Method       Comparison, count, search in the log. Commands in appendix B. All times UTC+07:00.
5 Findings     F-1 14 values differ    F-2 all 14 equal the last value below 200    F-3 entry in line 2280
6 Conclusions  C-1 (from F-1, F-2, F-3): supported, medium confidence
7 Limitations  The configuration of the job was not among the items. Other days were not compared.
8 Items after the examination: originals returned on 20 August, working copies kept for two years

Appendix A  Hash values     Appendix B  Commands and versions     Appendix C  Extracts of the three files""",
            pitfall="Do not hide the most important limitation on the last page. If one missing item could change the answer, the reader has to learn this together with the answer.",
            check=q("Chapter 5 of a draft says that the values were replaced by a job or by hand. The summary says: the values were changed by hand. What has to happen?",
                    "The summary has to name both explanations, as the findings do",
                    ["Nothing, because readers find the details in chapter 5", "Chapter 5 has to drop the job, so that both parts agree", "The summary needs the word probably in front of the words by hand"],
                    "A summary may not say more than the findings. Shortening chapter 5 would remove a true result to make the text look uniform. The word probably keeps the claim and gives it a degree that no finding supports.", 3),
            diagram=tree("Parts of a report and the question each part answers", "A tree with three branches: the first page answers what was asked and what the answer is, the main part shows findings and conclusions, and the appendices hold what is needed to repeat the work.",
                         [("Report", [("First page", ["Summary: question and answer", "Request: who, when, authority"]), ("Main part", ["Items: what was examined", "Method: how it was examined", "Findings: what was observed", "Conclusions: what it means", "Limitations: what stays open"]), ("Appendices", ["Hash values", "Commands and versions", "Extracts"])])]),
        ),
        lesson(
            "Uncertainty, review and release",
            [
                "Uncertainty has to be concrete. 'It is possible that' is true for nearly everything and tells the reader nothing. 'Consistent with' is incomplete, because the same findings may fit another explanation. Say which explanations you compared, which finding separates them, and what you could not examine. In the example, the log names a rule and the number 14, but it does not list the replaced lines. This is a useful limitation, since the reader learns what is missing and where it could be found. Use the defined classes and confidence levels of your organisation, and print their definitions in the report.",
                "Watch the direction of a probability. The ENFSI guideline for evaluative reporting asks examiners to judge how probable the findings are under each explanation, and not how probable the explanation is. Fourteen equal values in a row are expected if the rule hold-last replaced them. They would be unusual if somebody had invented values by hand. So the findings support the rule more than the edit by hand. The sentence 'the rule probably caused it' goes further. It also depends on facts outside the examination, for example on how many people had access and what other evidence shows.",
                "Before release, a second qualified person reviews the draft. This person did not take part in the examination and receives the evidence together with the text. Four checks are a good start. Does each reference lead to the quoted record? Does a central step give the same result when it is repeated? Does each conclusion follow from its findings, and was the strongest rival explanation considered? Does a sentence name a person or a motive without evidence? Reviews differ in depth, and an article by Horsman and Sunde from 2020 describes seven levels. Write into the case file how deep the review went, and keep the comments and your answers there.",
                "A released report is fixed. Give it a version number and a date, and keep the exact file with its hash value. If you find an error later, do not exchange the file silently. SWGDE requires a new report in which the changes are identified and explained and which refers to the original. Send it to everybody who received the first version. If somebody else discovers the error first, the reader will ask what else is wrong.",
            ],
            example="""
Draft     "The operator manipulated the values to hide the dust."
Reviewer  F-3 names a job and no person. Which item shows a reason?
Released  "The export log supports a replacement by the job clean-up (F-3). The items do not show who
          created the rule or for which purpose."

Draft     "The change is consistent with a technical error."
Reviewer  It is also consistent with a rule that works as planned. Which explanations did you compare?
Released  "All 14 values equal the last value below the limit of 200 (F-2). This is expected if the rule
          hold-last replaced them, and unusual for an edit by hand, which the items cannot exclude."

Draft     "There were no other changes."
Reviewer  Which days and which files did you compare?
Released  "The other 1,426 values of 11 August are equal in both files. Other days were not compared."

Check: 1,440 - 14 = 1,426""",
            pitfall="Do not delete every uncertain sentence after the review. A report without limitations has not become better. It has lost the information that a reader needs to judge it.",
            check=q("Two weeks after release you find a wrong date in chapter 5. The conclusion does not depend on it. What do you do?",
                    "Issue a new version that explains the change and refers to the first one",
                    ["Correct the date in the file and send the file again under the same number", "Tell the client by telephone, because the conclusion stays the same", "Leave it, and correct it only if somebody asks about the date"],
                    "Two different files with one number make it impossible to know which one a reader has. A telephone call leaves no trace in the report. Even a small error has to be corrected openly, because other people may use this date in their own timeline.", 4),
            diagram=flow("From finding to released report", "Six steps in order: finding, conclusion, draft with summary, peer review with comments, release with version and hash, and an amendment as a new version if an error appears later.",
                         [("Finding", "Statement with reference and limit"), ("Conclusion", "Names the findings it uses"), ("Draft", "Summary written last"), ("Peer review", "Comments and answers are kept"), ("Release", "Version, date, hash value"), ("Amendment", "New version names the change")]),
        ),
    ],
    artifacts=[
        artifact("Finding record", "Case file, one entry for each finding", "One statement with its reference, method, conclusion and limitation.", "It holds what the examiner noticed. A record that nobody looked at does not appear in it."),
        artifact("Evidence reference", "In every finding: item number, path, position and hash value", "The exact record in one version of the item.", "It leads nowhere if the item was exchanged, or if the path belongs to a working copy with another folder structure."),
        artifact("Examination notes", "Case file, written during the work", "How the result was reached, including failed attempts and empty searches.", "They are the basis of the report and not a replacement for it. They may use abbreviations that only the author knows."),
        artifact("Tool output", "Appendix: CSV, HTML or PDF export of a program", "What a program extracted from an item with given settings.", "It covers only the artifacts the tool supports, may contain errors and often holds personal data outside the question."),
        artifact("Hash list", "Appendix of the report", "That a reader has the same file that was examined.", "A hash value says nothing about the author of a file or about the truth of its content."),
        artifact("Review record", "Case file: comments, answers, names and dates", "Who checked which parts of the draft, and what was changed because of it.", "A signature alone does not show whether the reviewer opened the evidence."),
        artifact("Released report", "Client and archive, with version number, date and hash value of the file", "What was stated on that date, and on which basis.", "It reflects the items and the knowledge of that date. Later evidence needs an amended version."),
    ],
    note=case_note(
        "Forty reports and many words for certainty",
        "In 2021 the researcher Nina Sunde published a study of how digital forensics examiners write their conclusions. The material consisted of 40 reports that came from a quasi-experiment with examiners. The study counted which types of conclusion they used, and which content they gave that lets a reader judge how credible the results are. It then compared the numbers with a study of eight other forensic disciplines. The examiners tended to present a result in one of two ways: as a categorical conclusion, which states a fact without a degree of certainty, or as a strength of support. Their conclusions dealt with the source of a trace, with activities and also with the offence itself. The content showed deficiencies in reporting practice. For certainty the examiners used a large number of different expressions, and these did not refer to an established framework. The study calls for more research and for a stronger focus on quality control and peer review.",
        "If every examiner uses private words for certainty, readers cannot compare reports. Use defined terms, print the definitions, and let a second person test each term against the findings.",
        ("N. Sunde (2021): What does a digital forensics opinion look like? Science & Justice", "https://doi.org/10.1016/j.scijus.2021.06.010"),
    ),
    challenge=challenge(
        "Work on the investigation The Missing Document without the guide, and write the report for a reader who knows nothing about the case or about computers. Keep notes while you work, write the summary last, and leave the draft for at least an hour. Then review it with the four checks of lesson 4, as if another person had written it.",
        ["Every finding has an exact evidence reference, a method and a limitation.", "Every time has a date and a zone, and times from different sources are given in UTC as well.", "All hash values were copied from a tool and found again by a search in the finished text.", "Record, action, person and motive are kept apart in every sentence.", "The summary answers the question of the client and is not stronger than the findings.", "The notes list what the review changed."],
    ),
    practice=[
        q("The log of a laptop shows that the account intern-2 copied 40 files to a USB drive at 17:52. Which title fits the finding?",
          "40 files were copied to a USB drive through the account intern-2",
          ["An intern copied 40 confidential files shortly before closing time", "Data theft through the account intern-2 at 17:52", "Suspicious use of a USB drive by the account intern-2"],
          "The log shows an action, a number and an account. It does not show who used the account, that the files were confidential, or that the action was a theft. The word suspicious is a judgement and says nothing about what happened.", 1),
        q("A report says: we searched the mailbox with a standard tool and found 12 messages. Which information does another examiner need to repeat this?",
          "The item, the tool with its version and the exact search",
          ["The names of all people who wrote the 12 messages", "The client, the date of the request and the reason for the search", "The model of the computer on which the examiner ran the tool"],
          "The same data, the same method and the same settings lead to the same result. The senders are part of the result, the reason explains the purpose, and the model of the computer normally does not change what a search finds.", 2),
        q("You searched a web server log of August for the address 203.0.113.61 and found nothing. The entries of 12 to 14 August are missing. Which sentence belongs in the report?",
          "The available entries do not contain the address. 12 to 14 August are missing",
          ["The address did not contact the server in August. 12 to 14 August are missing", "There is no evidence of any kind about the address 203.0.113.61", "The address probably contacted the server between 12 and 14 August"],
          "The sentence has to name what was searched and what was not available. An empty search in an incomplete log does not exclude a contact, and the gap does not make a contact on those days probable.", 4, covers="absence-not-proof"),
    ],
    exam=[
        q("Which of these sentences can stand in a report as a finding?",
          "Line 2280 of E-02 is an entry of the job clean-up with the time 14:20:03 (UTC+07:00)",
          ["The server had been badly maintained since the beginning of August, which explains the change", "The clean-up job is the most likely reason for the complaint of the city", "Somebody must have noticed the wrong values before the complaint arrived"],
          "A reader can open the item, go to the line and check the statement. The other sentences are an evaluation, a conclusion without its basis and a guess about what a person knew.", 1),
        q("A program has produced a report of 900 pages about a laptop. The client asks you to send it instead of a written report. What is the best answer?",
          "Write a report with your findings and add the output as supporting material",
          ["Send it, because an automatic report is free of the errors of people", "Cut it down to the 20 pages that look important, and sign them", "Refuse to hand over any output, because clients cannot read it"],
          "The output lists what the program could read, but it does not answer the question, name limits or explain the method. A shortened version hides which pages were removed. Programs make errors too, so the decisive results need a check.", 2),
        q("One conclusion in your draft has no finding number behind it. You remember that a colleague mentioned the fact in a conversation. What do you do?",
          "Examine and document it as a finding, or take the conclusion out",
          ["Keep the conclusion and name the colleague in brackets", "Move the conclusion to the summary, where numbers are not needed", "Add the number of the finding that comes closest to it"],
          "A conclusion needs a basis that a reader can check. A remark in a conversation has no evidence reference. A number that does not fit is worse than none, because it claims a basis that does not exist.", 3),
        q("A draft says: the deletion is consistent with an automatic clean-up. Why does the reviewer object?",
          "The same deletion may fit other explanations, and the draft names none of them",
          ["The phrase claims a certainty that a digital examiner can never reach", "The draft gives no percentage, and a reviewer needs one for every explanation", "A report may list log entries but may not mention explanations"],
          "The phrase is weak because it is incomplete. The reader has to learn which explanations were compared and which finding separates them. Percentages without data would be invented, and explanations are allowed when their basis is given.", 4),
        q("A reviewer receives only the text of a report and returns it with corrected commas. Which part of the review is missing?",
          "The comparison of the references and conclusions with the evidence",
          ["The signature of the client below each of the findings", "A second report about the same question by the reviewer", "The deletion of all sentences that express uncertainty"],
          "The reviewer has to open at least the decisive records and test whether each conclusion follows from its findings. A complete second report is a possible but rare form of review. The client does not approve findings, and stated limits belong in the report.", 4),
    ],
    sources=[
        ("SWGDE: Requirements for Report Writing in Digital and Multimedia Forensics (2018)", "https://www.swgde.org/wp-content/uploads/2023/11/2018-11-20-SWGDE-Requirements-for-Report-Writin.pdf"),
        ("SWGDE: Best Practices for Computer Forensic Examination (2018)", "https://www.swgde.org/wp-content/uploads/2024/05/2018-07-11-SWGDE-Best-Practices-for-Computer-Fo.pdf"),
        ("NIST SP 800-86, section 3.4: Reporting", "https://csrc.nist.gov/pubs/sp/800/86/final"),
        ("ENFSI Guideline for Evaluative Reporting in Forensic Science", "https://enfsi.eu/wp-content/uploads/2016/09/m1_guideline.pdf"),
        ("G. Horsman and N. Sunde (2020): Part 1: The need for peer review in digital forensics", "https://doi.org/10.1016/j.fsidi.2020.301062"),
    ],
    python=[],
)
