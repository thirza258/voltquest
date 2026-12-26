"""DF-411 Expert Investigation & Expert Witness Practice."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q

COURSE = course(
    "DF-411",
    summary="Work as an expert whose opinion others rely on: plan the methodology, state uncertainty in clear words, pass a peer review, write a defensible report, and reply to questions without leaving your field or the evidence.",
    objectives=[
        "Explain the duties of an expert: independence, a defined scope and open disclosure.",
        "Plan an examination in writing, with propositions and expected results, before you look at the data.",
        "State the uncertainty of each conclusion and the explanations that remain possible.",
        "Review the work of another examiner, and separate a difference of opinion from an error.",
        "Reply to questions within your expertise and correct your own error openly.",
    ],
    lessons=[
        lesson(
            "The role and the duties of an expert",
            [
                "A witness of fact reports what happened: you created an image on 4 May, and the hash matched. An expert may add an opinion, because knowledge and experience allow a conclusion that others cannot draw. One report often contains both, so mark which sentence is which. The first duty is independence. In England and Wales, rule 19.2 of the Criminal Procedure Rules 2025 asks for an opinion that is objective and unbiased. This duty overrides any obligation to the person who gives the instructions or pays. An internal inquiry in a company has no judge, but the same standard helps there. Test your draft with one question: would you write the same sentences if the other side had asked you?",
                "The second duty is to stay within a defined scope. Ask for the instruction in writing: the questions, the items, the period and the authority to examine them. DF-110 explains where they belong in a report. Then define what you are competent in. SWGDE 23-Q-001 (version 1.1, 2024) gives an example: an examiner who is trained only for desktop and laptop computers should not answer questions about mobile devices, and should explain why. List the training and experience that matter for this case, not every certificate you own. If you find something outside the instruction, do not follow it on your own. Record what you saw, stop at that point, and ask the person who gave the instruction. A wider search needs a wider authority.",
                "The third duty is disclosure. Name every connection that could influence you or appear to do so: earlier work for one side, a personal relation, a fee that depends on the result. Disclose also what does not fit your conclusion, such as a failed test, a contrary finding or a known limit of your tool. In England and Wales, the expert must tell the instructing party about anything that might reasonably be thought capable of undermining the reliability of the opinion, and that party must give notice of it to the others. The expert must also inform all parties and the court when the opinion changes. A reader who learns of a weakness from you can judge it. A reader who learns of it from somebody else will ask what more you left out.",
                "Whether a court admits an opinion depends on the country and the type of case. This lesson gives background and is not legal advice. Ask a lawyer who knows the court. As one example, Rule 702 of the United States Federal Rules of Evidence, amended in 2023, puts the burden on the party that calls the expert. Four points must be more likely than not. The knowledge helps, the facts or data are sufficient, and the principles and methods are reliable. The opinion also reflects a reliable application of them to the case. International standards describe good practice and do not decide on admission. ISO/IEC 27037:2012 covers identification, collection, acquisition and preservation, 27041:2015 the suitability of methods, 27042:2015 analysis and interpretation, and 27043:2015 the investigation process.",
            ],
            example="Fictional instruction: On which computer was tender-v7.pdf created, and when? Items EX-01 to EX-04.\n\n"
                    "Sentence in the draft                                         Kind          Decision\n"
                    "I created the image of EX-01 on 4 May 2026.                   fact          keep\n"
                    "The file was first written to EX-01 on 3 April 2026.          finding       keep, add source and clock check\n"
                    "The file was probably exported from offer.odt on EX-02.       opinion       keep, add reasons and alternatives\n"
                    "The contractor broke the contract.                            legal view    delete, not for the examiner\n"
                    "The voice in memo.m4a belongs to the contractor.              other field   delete, name the field needed\n"
                    "EX-04 also contains private medical letters.                  no scope      leave out, inform the client",
            pitfall="Do not become the advocate of the side that pays you. If one inconvenient finding is missing from the report, readers have a reason to doubt the others as well.",
            check=q("Your client asks you to remove a failed test from the report, because nobody has asked about it. What do you do?",
                    "You keep the test and explain what its failure means for the conclusion",
                    ["You remove the test and mention it only if somebody asks for it later", "You remove the test, because the client decides about the content", "You repeat the test until it passes, and report only the last run"],
                    "A failed test can weaken the conclusion, so the readers need it. Silence until somebody asks is not disclosure. The client decides on the questions, but not on the findings. Reporting only the run that passed would mislead every reader.", 1),
        ),
        lesson(
            "Methodology and uncertainty",
            [
                "A methodology is the reasoned path from the question to the conclusion. Write it down before you open the evidence. Name at least two propositions, which DF-316 calls hypotheses, and for each one the traces that you expect if it is true. Name the items and tools, and state which result would change your mind. The order matters, because a person who knows the wanted answer notices what fits. Limit what you know for the same reason. The code of the Forensic Science Regulator for England and Wales says that experts should guard against seeing information that their task does not need, such as previous convictions. If you receive such information, record it. A note that the contractor \"always lies\" does not help anybody to read a timestamp.",
                "Uncertainty has several sources, and each needs its own treatment. Data can be missing: overwritten, encrypted or never recorded. Measurements have a limit, for example the resolution of a time field and the error of a clock. Tools were tested under certain conditions, and your case may be different. An interpretation is open when several actions leave the same trace. The attribution to a person is a separate step with its own gaps. For each source, write what you did to reduce it and what remains. Put the remaining uncertainty next to the conclusion that it affects. A list of general limits in an appendix does not tell the reader which conclusion is weak.",
                "Choose words with a fixed meaning and define them in the report. This platform uses four: confirmed, supported, inconclusive and contradicted. Avoid words that promise more than the method can deliver. SWGDE 22-Q-001 (version 1.1, 2022) advises against \"reasonable degree of scientific certainty\" and \"to the exclusion of all others\". The National Commission on Forensic Science in the United States held the view that the first phrase has no scientific meaning and may mislead. Be careful with \"consistent with\" too. A file that was copied by a backup program is also consistent with a theft. If you use the phrase, name the other explanations that the finding fits equally well, or say which one it fits better and why.",
                "Sooner or later somebody asks for your error rate. Digital forensics has no single number, and inventing one is worse than having none. Give what you have. For a step with a measured rate, state the rate, the tested population and the interval. DF-409 explains how to measure one. For the tools, state the tests, the versions and the conditions. Then explain which mistakes would change the conclusion and how you looked for them. You may have used a second tool, checked the bytes by hand or asked a colleague to repeat the step. A proficiency test shows how you performed on one set of tasks. It is useful background, and it is not the probability that your present conclusion is wrong.",
            ],
            example="Extract from a written plan (fictional)\n\n"
                    "Question        Was tender-v7.pdf uploaded from laptop EX-01 on 3 April 2026?\n"
                    "Proposition A   It was uploaded from EX-01.\n"
                    "Proposition B   It was uploaded from another device with the same login.\n"
                    "Expected        A: upload page in the browser history of EX-01, connection in the proxy log\n"
                    "                B: neither of them, and another client address in the server log\n"
                    "Would change    A connection from EX-01 at that time, but to another service\n\n"
                    "Time            server log 22:41:07 UTC. On the day of collection its clock was 12 s slow, good to 3 s.\n"
                    "Statement       Upload between 22:41:16 and 22:41:22 UTC, if the clock had the same error on 3 April.\n"
                    "Remaining gap   No comparison of the clock exists for 3 April itself.",
            pitfall="Do not choose the propositions after you have seen the result. A plan that was written afterwards describes the path that you took, and it hides the paths that you never tried.",
            check=q("A draft says: the deleted folder is consistent with an attempt to hide data. What does the sentence need before it can stay?",
                    "The other explanations that fit the finding, and a comparison with them",
                    ["A stronger wording, because the reader may overlook the finding", "The number of years that the examiner has worked in this field", "A percentage that expresses how certain the examiner feels"],
                    "Tidying up, a cleaning tool or a synchronisation also delete folders. Without these alternatives the sentence suggests more than the finding supports. Experience and a felt percentage do not replace the comparison.", 2),
        ),
        lesson(
            "Peer review, disagreement and error",
            [
                "Different reviews find different mistakes. An administrative review checks names, item numbers and completeness. A technical peer review asks whether the work answers the question, whether the method fits, whether the logic holds and whether the limits are stated. A check of critical findings goes deeper: a second person examines the finding itself. The code of the Forensic Science Regulator calls a finding critical if it has a significant impact on the opinion and one more condition is met. Either it cannot be repeated, or another qualified person could reach a different opinion. You can find candidates with a simple test. Assume that one finding is wrong, and read your conclusion again. If it falls, that finding deserves a second examination. A second reading of the text is not enough.",
                "Decide what the second person may know. In an open check, the reviewer knows your result. This is enough when objective data support the finding fully, for example a hash comparison. In a blind check, the reviewer receives the item, the question and the method, but not your result. The same code asks for a blind check when the finding rests on experience more than on objective data, or when this check is the only real quality control for it. Record four things: which finding was checked, by whom, when, and whether the reviewer agreed. Write also whether the check was open or blind. The sentence \"the report was reviewed\" tells a reader almost nothing about what was examined.",
                "Two competent people can disagree. Perhaps both read the data correctly and give a gap in a log a different weight. That is a difference of opinion. Do not settle it by rank, and do not choose a position between the two. Go back to the data, ask a third person, and if the difference remains, report both views with their reasons. An error is something else: a wrong item number, a misread time zone, a tool used outside its tested range. An error is corrected, and its cause is examined, because the same cause may have affected other cases. The two are easily confused in both directions. People defend an error as an opinion, and they treat an honest second opinion as a mistake.",
                "When you find an error after delivery, act before anybody asks. Decide which conclusions depend on it. Write an amended report with a new version number, the date, the old sentence, the new sentence and the reason. Send it to everybody who received the first version. Your client may be only one of them. Keep the first version, because people have acted on it and may have to explain what they did. Then look for the cause, and check the other cases in which the same tool or habit was used. DF-410 explains how run manifests help. If a hearing is planned, inform the lawyer who called you at once. The exact duty depends on the country.",
            ],
            example="Amendment to report 2026-118 (fictional)\n\n"
                    "Finding       invoice-archive.zip on memory card EX-03, FAT32, creation time bytes 80 81 83 5C\n"
                    "Version 1     The archive was copied on 3 April 2026 at 16:12 UTC, after the account was locked (14:30 UTC).\n"
                    "Review        FAT stores local time without a zone. The tool had printed the value with the mark UTC.\n"
                    "Check         0x5C83 = 2026-04-03, 0x8180 = 16:12:00. The laptop that wrote the card was set to UTC+2.\n"
                    "Version 2     The archive was copied on 3 April 2026 at 14:12 UTC, before the account was locked.\n"
                    "Effect        Conclusion 2 of version 1 is withdrawn. Conclusions 1 and 3 do not change.\n"
                    "Sent to       all four recipients of version 1, on the day of the correction\n"
                    "Cause         display setting of the tool. Nine other cases checked, one more report amended.",
            pitfall="Do not replace the file of a delivered report without a word. Two versions with the same date and different sentences destroy the trust in both, even if the correction was right.",
            check=q("You and the reviewer read the same data correctly and used suitable methods, but you weigh a gap in the log differently. A third colleague cannot settle it. What does the report say?",
                    "Both opinions with their reasons, and that the difference remains",
                    ["Your opinion only, because you are the one who signs the report", "The opinion of the colleague who has the most years of experience", "A position in the middle, because it is closest to both opinions"],
                    "Nobody made an error here, so there is nothing to correct. The reader needs to know that competent people disagree and why. Rank is no evidence, and a middle position is an opinion that nobody holds.", 3),
            diagram=flow("From a critical finding to the report", "Five steps in order: select the critical findings, check them open or blind, compare the results, separate an error from a difference of opinion, and record the outcome in the report.",
                         [("Select", "Would the conclusion fall without it?"), ("Check", "Open for data, blind for judgement"), ("Compare", "Agreed or not, by whom, when"), ("Sort", "Error: correct. Opinion: report both"), ("Record", "Version, reasons, recipients")]),
        ),
        lesson(
            "A defensible report and calm replies",
            [
                "A defensible report lets a stranger follow each conclusion back to the data. Number the conclusions. Under each one, name the findings it rests on, and for each finding the item, the file or record, the offset and the tool version. Rule 19.4 in England and Wales shows what else readers expect. It asks for the qualifications of the expert, the literature used and the facts that the expert was given. It also asks for the range of opinion on disputed points and for a summary of the conclusions. Say what you did not examine and why. Write the summary for a reader who will see only that page. If a sentence needs a technical term, explain it there and use it in the same way everywhere.",
                "Keep three levels apart: record, account and person. A log shows that something was recorded for an account or a device. That the account belongs to somebody is a second statement and needs its own source. That this person sat at the keyboard is a third one, and data from the device alone seldom shows it. Hash values invite the same mistake. Two files with the same SHA-256 have the same content for every practical purpose. The value does not show who wrote the content, who copied it or which copy existed first. The author field of a document holds a name that was set in a program. Use neutral words, so write \"the account c.holm\" and not \"the suspect\".",
                "Questions may come from a judge, a manager or another expert. Listen to the whole question, and answer the one that was asked. SWGDE 22-Q-001 advises witnesses to ask when a question is unclear and to say so when they do not know the answer. A question that asks for yes or no may need a condition, and you can state it: \"yes, if the clock was right\". When a question starts with an assumption, say that your reply depends on it. Admit what is true, even if it does not help: an administrator could have changed this log. Then add what you know about it, for example that a copy on another server agrees. If the question belongs to another field, say so and stop there.",
                "Prepare by attacking your own report. Open every reference and check that it still leads to the right bytes. Ask a colleague to question you for an hour and to begin with the weakest point. Bring your notes, because in many places they can be requested. Check the date of every rule and guideline that you quote. SWGDE 22-Q-001 of September 2022 prints Rule 702 as it read before the amendment of 2023. The document was right when it was written, and a quotation from it would now be out of date. During the questions, keep your tone the same for both sides. A calm \"I did not examine that\" is a complete reply, and it protects everything else that you said.",
            ],
            example="Question   So the contractor wrote this tender?\n"
                    "Weak       Yes, the hash values are identical.\n"
                    "Better     The file on EX-03 and the submitted file have the same content. This does not show who wrote\n"
                    "           it or which copy is older.\n\n"
                    "Question   Can you rule out that somebody else used the account?\n"
                    "Better     No. The log shows the account and the device. I had no evidence about who sat there.\n\n"
                    "Question   What is your error rate?\n"
                    "Better     There is no single figure for such an examination. The parser was tested with 40 files of known\n"
                    "           content, version and results are in Appendix B. A colleague repeated findings 2 and 5 blind.\n\n"
                    "Question   Was the phone used that evening?\n"
                    "Better     I did not examine the phone, and phones are not my field.",
            pitfall="Do not fill a silence. After a complete reply, many people add a guess to be helpful, and the guess is the sentence that will be quoted.",
            check=q("You examined a server. In the hearing somebody asks how long the battery of a certain phone lasts. What is the best reply?",
                    "You say that this is outside your examination and your expertise",
                    ["You give a careful estimate and say clearly that it is only an estimate", "You refuse to reply to any more questions on that day", "You look it up on your own phone and give the result"],
                    "An estimate from an expert is heard as an expert opinion, even with a warning. A quick search does not make you an expert for batteries. One question outside your field is no reason to stop replying to the others.", 4),
        ),
    ],
    artifacts=[
        artifact("Written instruction", "First page of the case file", "The questions, items, period and authority that define the scope.", "It shows what was asked. It does not show whether the question can be answered from these items."),
        artifact("Plan of the examination", "Case file, dated before the analysis", "Propositions, expected results and methods, fixed before the result was known.", "Only a reliable date shows that it came first. A good plan can still be carried out badly."),
        artifact("Examination notes", "Case file, written during the work", "What was done, when, with which version, and what was seen, including failed attempts.", "Notes written from memory at the end are weaker. They cannot show steps that nobody wrote down."),
        artifact("Record of checks", "Beside each critical finding", "Which finding was checked, by whom, when, open or blind, and whether the reviewer agreed.", "Agreement of two people is no proof. Both may share the same wrong assumption."),
        artifact("Versions of the report", "Case file and list of recipients", "What was known and said on which date, and who received it.", "It does not show who read it or acted on it."),
        artifact("Validation records", "Quality folder of the laboratory", "Under which conditions tools and methods were tested, and with which results.", "They cover the tested versions and conditions, and not the present case automatically."),
    ],
    note=case_note(
        "What a study of examiners can show",
        "In 2022 NIST published the results of a black-box study for digital forensic examiners (NISTIR 8412). Such a study measures the results of people without asking how they reached them. Anybody who stated that they do digital forensics as part of their work could register. There were two mock examinations, one of a mobile device and one of a hard drive, each with 24 multiple-choice questions and the option to skip a question. For the mobile test 394 people registered and 77 returned results. For the hard-drive test 450 registered and 102 returned results. Nobody answered all questions of a test correctly. NIST concluded that examiners could answer difficult questions, and that the small samples did not allow definite conclusions about the field. The authors write that the study did not seek to establish an error rate for the field and that it is not representative of casework.",
        "If somebody quotes this study as the error rate of digital forensics, you can say what it measured, who took part, and that its authors did not seek to establish such a rate.",
        ("NISTIR 8412: Results from a Black-Box Study for Digital Forensic Examiners", "https://nvlpubs.nist.gov/nistpubs/ir/2022/NIST.IR.8412.pdf"),
    ),
    challenge=challenge(
        "Work on the investigation The Second Opinion without the guide. You review the findings of another examiner. Read the instruction first, write down what you would expect to find, and examine the evidence before you read the conclusions. Then compare, and be as strict with your own result as with the other one.",
        [
            "Every conclusion of the first examiner is marked as confirmed, supported, inconclusive or contradicted, with evidence references.",
            "Errors and differences of opinion are listed separately, each with the reason.",
            "Your own uncertainty is stated beside each conclusion, together with the explanations that remain.",
            "The wording about the other examiner is neutral and concerns the work, not the person.",
            "The review names what you did not examine and which questions lie outside your expertise.",
        ],
    ),
    practice=[
        q("While you look for an invoice, you find private medical letters on the same disk. The instruction mentions invoices only. What do you do?",
          "Stop reading them, note the discovery and ask for instructions",
          ["Read them all, because they might become important later on", "Copy them into the report, so that nobody can accuse you of hiding them", "Delete them from the image, and note the deletion in the report"],
          "The instruction defines your authority, and private data outside it needs a new decision. Reading on or publishing the letters exceeds it. Deleting anything from an image destroys the integrity of the evidence.", 1),
        q("A colleague will check your most important finding. It rests on your experience with a rare file format. What do you hand over for the check?",
          "The item, the question and the method, but not your result",
          ["The finished report, so that the colleague can follow your thoughts", "Only the result, so that the colleague can confirm it quickly", "The item, the question, the method and also your own result"],
          "The finding depends on judgement, so the check should be blind. Somebody who knows the result tends to see what fits. For findings that objective data support fully, an open check can be enough.", 3),
        q("Which sentence belongs in a defensible report about a login record?",
          "The account c.holm logged in to SRV-02 at 07:03:21 UTC (EX-04, line 118)",
          ["C. Holm logged in to SRV-02 in the early morning, as the log EX-04 proves", "The suspect gained access to SRV-02, which the log EX-04 clearly confirms", "Somebody was probably on SRV-02 in the morning, according to the logs"],
          "The sentence states what the record shows, with item and line. The sentences about C. Holm and \"the suspect\" turn an account into a person. The one with \"probably\" is so vague that nobody can check it.", 4),
    ],
    exam=[
        q("You worked for one of the parties two years ago. You believe that this does not influence you. What do you do?",
          "You disclose the earlier work and let the others judge it",
          ["You say nothing, because you know that you are neutral", "You mention it only if the result of the examination favours that party", "You disclose it at the end, together with the invoice"],
          "Disclosure concerns everything that could influence you or appear to do so, and it has to come early. Your own feeling of neutrality cannot be checked by others. Making it depend on the result is a sign of bias in itself.", 1),
        q("A manager asks for the error rate of your examination. Your parser was tested with known files, and a colleague repeated one step. What do you say?",
          "You describe these tests and their limits, and that no single rate exists",
          ["You say one percent and call it a careful estimate from experience", "You say zero, because the test of the parser did not show any error", "You quote the rate of a published study, because it covers the whole field"],
          "There is no measured rate for the examination as a whole. The tests and the repeated step are what you know. An invented number misleads, a test without errors does not show a rate of zero, and a study describes its own participants and tasks.", 2),
        q("The reviewer notices that you read a local time as UTC. The conclusion changes. What is this, and what follows?",
          "An error: amend the report and inform everybody who received it",
          ["A difference of opinion: describe both views in the report", "An error: exchange the file quietly, since the report is only two days old", "A small matter: mention it when somebody asks about the time"],
          "A misread time zone has a right and a wrong answer, so it is no matter of opinion. The recipients may already rely on the first version, so they must learn of the change. A quiet exchange creates two versions of the truth.", 3),
        q("The PDF on a contractor's laptop and the tender of a competing company have the same SHA-256. The draft says that the contractor wrote the tender. What do the data support?",
          "Both files have the same content, and the writer is unknown",
          ["The contractor wrote it, because a hash works like a signature", "The company copied the file from the laptop of the contractor", "The file on the laptop is the original, because it was found first"],
          "The hash compares content. It holds no information about a person, a direction of copying or an age. Other sources can address these questions, for example metadata, mail logs and drafts, and each has its own limits.", 4, covers="hash-not-authorship"),
        q("You are asked: \"The log was never changed, was it?\" You found no sign of a change, and a copy on another server agrees. An administrator would have had access. What is the best reply?",
          "I found no sign of a change and a second copy agrees, but an administrator had access",
          ["No, it was never changed, because I would have found any change during my examination", "I cannot say anything about it, because an administrator had access to the log all the time", "That is a question for the administrator, and it lies outside my field and my examination"],
          "This reply gives the finding, its support and its limit. A plain \"no\" promises more than an examination can show. A refusal throws away the useful comparison with the copy, and the integrity of a log is within the field of the examiner.", 4, covers="absence-not-proof"),
    ],
    sources=[
        ("Federal Rules of Evidence, Rule 702 with committee notes (Cornell Legal Information Institute)", "https://www.law.cornell.edu/rules/fre/rule_702"),
        ("The Criminal Procedure Rules 2025, Part 19: Expert evidence (England and Wales)", "https://www.legislation.gov.uk/uksi/2025/909/part/19"),
        ("Forensic Science Regulator: Code of Practice, version 2 (England and Wales)", "https://www.gov.uk/government/publications/forensic-science-activities-statutory-code-of-practice-version-2"),
        ("SWGDE 22-Q-001: Introduction to Testimony in Digital and Multimedia Forensics", "https://www.swgde.org/documents/published-complete-listing/22-q-001-introduction-to-testimony-in-digital-and-multimedia-forensics/"),
        ("SWGDE 23-Q-001: Best Practices for Personnel Presenting Digital Evidence in Legal Proceedings", "https://www.swgde.org/documents/published-complete-listing/23-q-001-best-practices-for-personnel-presenting-digital-evidence-in-legal-proceedings/"),
        ("National Commission on Forensic Science: Use of the term reasonable scientific certainty", "https://www.justice.gov/ncfs/file/795146/download"),
        ("ISO/IEC 27037:2012, entry in the IEC webstore", "https://webstore.iec.ch/en/publication/11317"),
    ],
)
