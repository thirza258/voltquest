"""DF-409 Anti-Forensics & Evidence Reliability Research."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q, timeline

COURSE = course(
    "DF-409",
    summary="Measure how reliable an artifact is instead of assuming it: build clock drift models from reference points, test signs of manipulation in controlled experiments, and state the strength of evidence with its alternatives.",
    objectives=[
        "Measure error rates with known data and state them with an interval and their conditions.",
        "Model clock drift from reference points, with offset, rate, uncertainty and a test of the model.",
        "Design an experiment with controls that shows what a sign of manipulation is worth.",
        "Express the strength of evidence as a likelihood ratio against a named alternative.",
        "Report a conflict between sources without hiding or averaging it.",
    ],
    lessons=[
        lesson(
            "What reliable means and how to measure it",
            [
                "DF-315 showed which signs can point to manipulation. This course asks how much such a sign is worth, and how you find out. Begin with the statement that you want to make, because no artifact is reliable in general. The same timestamp can be good evidence that a program wrote a file, and poor evidence that a person worked at that moment. For one statement, ask two questions. Validity asks whether the artifact shows what the statement says. Repeatability asks whether the same action leaves the same trace again, on this version and with these settings. A clock that is always ten minutes slow is repeatable and still wrong. Documentation and experiments answer both questions, and the answers hold for the conditions that were tested.",
                "Errors come in two kinds. Random errors differ from one measurement to the next, so repeated measurements show their size. Systematic errors return in the same way whenever the same condition occurs. NIST IR 8354 (2022) states that digital processes tend to have systematic errors. A parser that misreads a time zone field misreads it in every run, and twenty runs on the same file repeat the mistake twenty times. What you need is variety: other versions, other settings, other ways to create the file. SWGDE makes the same point in its document on error mitigation (12-Q-001, version 2.0, 2018) and adds that an error rate needs a stable population. For a tool, the list of conditions under which it fails is usually more useful than a percentage.",
                "A rate makes sense when you draw independent cases from a defined population, for example one file from each of several hundred volumes. Count four results: true positives, false negatives, false positives and true negatives. The share of manipulated files that the sign finds is its sensitivity. The share of untouched files that it marks by mistake is its false positive rate. Both are estimates from a sample, so give an interval. The NIST/SEMATECH handbook describes the Wilson method, whose lower limit cannot become negative. No error in the sample does not mean that the rate is zero. If n independent cases show no error, the upper limit at 95 percent confidence is 1 - 0.05^(1/n), roughly 3/n. If the true rate were as high as this limit, only about 5 of 100 samples of this size would show no error.",
                "A rate belongs to the files, versions and tools of the reference set. NIST IR 8354 asks users to understand the context of an error rate, because it can vary with the technology and the way it is used. Before you apply a published rate to a case, compare the conditions: the version of the operating system, the filesystem, the way in which files were copied, the age of the data. If your case differs in a condition that matters, write that no rate is known for it. You can still use the sign as an observation with several possible explanations. The same caution applies to your own tests. A reference set that comes from your own laptop describes your laptop.",
            ],
            example="Fictional validation of one sign of changed file times. Every file comes from a different volume, and the\n"
                    "history of each file is known.\n\n"
                    "                        sign present   sign absent   files\n"
                    "times were changed          171              9         180\n"
                    "times were not changed       14            406         420\n\n"
                    "Sensitivity            171 / 180 = 95.0 %    Wilson 95 % interval  90.8 % to 97.3 %\n"
                    "False positive rate     14 / 420 =  3.3 %    Wilson 95 % interval   2.0 % to  5.5 %\n\n"
                    "No error in n independent cases, upper limit 1 - 0.05^(1/n):\n"
                    "n = 20: 13.9 %      n = 60: 4.9 %      n = 300: 1.0 %",
            pitfall="Do not turn repeated runs into an error rate. Two hundred files that one script processed on one computer are one condition, tested two hundred times. The number 200 says nothing about other versions or other machines.",
            check=q("A parser reads the same image 50 times and gives the same correct result each time. What does this show?",
                    "The parser is repeatable on this image and in this environment",
                    ["Its error rate is below 6 percent at a confidence of 95 percent", "Its error rate is zero for all images of this format", "Random errors can be excluded for other parsers as well"],
                    "Fifty runs on one input test one condition. The formula for zero errors needs independent cases, and these runs are copies of each other. An error that depends on another version or another image would never appear in this test.", 1),
        ),
        lesson(
            "Clock drift as a model with a test",
            [
                "A clock error has two parts: the offset at one moment, and the rate at which it changes, called clock drift. The rate is given in parts per million (ppm), and 1 ppm is 86.4 milliseconds per day. RFC 5905, the specification of the Network Time Protocol (NTP) version 4, assumes a tolerance of 15 ppm, about 1.3 seconds per day. To model a clock you need at least two reference points, moments at which you know both the reading of the device and the time in UTC. Here an offset is the device reading minus UTC, so a positive value means a fast clock (NTP counts the other way). The acquisition gives one point. A mail header, a server log or an old synchronisation record can give another. With the offsets o1 at t1 and o2 at t2, the rate is (o2 - o1) / (t2 - t1). The offset at a time t is o1 + rate x (t - t1).",
                "State the uncertainty of the result. If each reading is good to within e, the calculated offset is also good to within e at every moment between the two references. Outside that period the limit grows. Call the distance from the first reference f, measured in lengths of the reference period. For f greater than 1 the limit is (2f - 1) x e. One full period after the second reference, f is 2 and the limit is three times e. This covers only the error of the readings. It assumes that the clock ran at a constant rate and that nothing set it in between. Two references cannot test this assumption, because a straight line always fits two points. A third reference can: the model predicts its offset, and you compare.",
                "Clocks are also set. A step is a sudden change by a person, a program or time synchronisation. A gradual correction changes the rate for a while and leaves no jump. The Windows Time service sets the clock at once when the error is larger than MaxAllowedPhaseOffset, by default 300 seconds on members of a Windows domain and 1 second on stand-alone systems. A smaller error is normally removed gradually, although a second check of the correction rate can also lead to an immediate change. Above an upper limit, the service only logs an event: by default 15 hours on stand-alone systems, 48 hours on domain controllers, none on other domain members. Security event 4616 records a changed system time with the previous time, the new time and the account. On Linux, look at the log of the synchronisation service and at the OLD_TIME and NEW_TIME records that the login file wtmp can hold. Each step begins a new segment, so the model becomes a chain of straight lines.",
                "Check the reference as strictly as the device. A syslog message in the format of RFC 5424 can carry the element timeQuality. Its parameter isSynced says whether the sender was synchronised to an outside source, and syncAccuracy says how many microseconds the sender thinks its clock may be off. Both are statements of the sender about itself. Other conditions break the straight line without any attacker. Examples are an empty battery, a paused virtual machine and a system that was restored from a snapshot. A program may also write local time into a UTC field. If a third reference disagrees by more than the reading error, do not average. Search for the step, and correct each entry with the references from its own segment.",
            ],
            example="Reference 1   2026-03-03 08:00:00 UTC   device shows 08:00:12.4   offset +12.4 s\n"
                    "Reference 2   2026-03-17 20:00:00 UTC   device shows 20:00:47.9   offset +47.9 s   (each good to 0.5 s)\n\n"
                    "Period   14.5 days = 1,252,800 s\n"
                    "Rate     (47.9 - 12.4) / 1,252,800 = 28.3 ppm = 2.45 s per day\n\n"
                    "Device entry   2026-03-11 02:15:30\n"
                    "Offset then    12.4 s + 670,499 s x 28.3 ppm = 31.4 s\n"
                    "UTC            02:14:58.6, correction good to 0.5 s\n"
                    "Wrong ways     first offset only: 02:15:17.6     last offset only: 02:14:42.1\n\n"
                    "Test   For 2026-03-10 12:00 UTC the model predicts +29.9 s. A mail header that gives +30.2 s fits.\n"
                    "       A header that gives +3.1 s does not fit: search for a change of the clock.",
            pitfall="Do not apply the offset from the day of acquisition to a whole month of entries. In the example, that single value would place the entry of 11 March 16.5 seconds too early, enough to change the order of a login and a download.",
            check=q("A device was 4 s fast on 1 May and 10 s fast on 4 May, both at noon and each good to 1 s. The clock kept its rate. How fast was it at noon on 10 May?",
                    "22 s, good to 5 s",
                    ["22 s, good to 1 s", "10 s, good to 1 s", "16 s, good to 5 s"],
                    "The rate is 2 s per day, so nine days after the first reference the offset is 4 + 18 = 22 s. The distance f is 9 / 3 = 3, and the limit is (2 x 3 - 1) x 1 s = 5 s. The limit of 1 s holds only between the two references.", 2, covers="clocks-matter"),
            diagram=timeline("One drift segment and its test", "A timeline of March 2026 with two reference points, an event between them and a third reference. The third reference tests whether the straight line between the first two is right.",
                             [("3 March", "Reference 1: offset +12.4 s", "data"), ("10 March", "Third reference: model predicts +29.9 s, compare", "warn"), ("11 March", "Event on the device, calculated offset +31.4 s", "key"), ("17 March", "Reference 2, acquisition: offset +47.9 s", "data"), ("After 17 March", "Outside the references the limit grows", "warn")]),
        ),
        lesson(
            "Signs of manipulation under experiment",
            [
                "A sign of manipulation is an observation that is more frequent when somebody changed the data than when nobody did. It is never the change itself. Take a modification time without any fraction of a second, on a filesystem that stores finer times. A tool that sets times in whole seconds leaves this sign. Programs that unpack or synchronise files can leave exactly the same sign, because the archive format or the transfer protocol carries no fractions of a second. So list the innocent causes before you test the suspicious one. The usual candidates are copying, unpacking, installing, synchronising, restoring a backup, a change of the clock and a mistake in your own parser. If ordinary use can produce the sign, it is a reason to look for a second, independent trace.",
                "To learn how a sign behaves, plan an experiment. Write down the question and the expected result first. Start every run from the same state, for example a restored snapshot, and change one thing at a time. Include controls. In a positive control you change the data yourself, so the sign should appear. In a negative control you do everything except the change. A third control covers ordinary actions that might look the same. Let a script write the log of what was done, so that the truth does not depend on memory. Give the files neutral names in random order, and let another person judge them without the key. Record the build of every tool, because the result belongs to these builds.",
                "The table below comes from such an experiment, made for this course on one computer. Files received their times in seven ways, and within each way every file gave the same result. The whole-second sign appeared after the time had been set by hand, but also after unpacking a ZIP archive and after synchronising with openrsync, the rsync program of macOS. On this system no file that a program wrote in place showed the sign. But the sign does not separate setting by hand from unpacking a ZIP archive or synchronising. The second column shows that every method that restored an older modification time also left a creation time equal to it. An examiner who expects a copy to carry a later creation time would not find it here. Do not transfer the table to NTFS or to other builds without a new test.",
                "Published research shows what to test and what to trust. In the study from the case note of DF-315, ten advanced students changed the order of events on a running system. The authors separate two kinds of traces. First-order traces are contradictions in the changed data itself. Second-order traces are left elsewhere by the act of changing. The authors also list factors that make a source harder to change. Among them are the permissions that a change needs, integrity checks, and matching information on another system. Implicit order, such as increasing record numbers, is another factor. Use these factors when two sources conflict. A numbered record on a second machine deserves more weight than a field that every user can edit. The factors support a judgement and give no probability. The authors present them as a first proposal.",
            ],
            example="Measured for this course: macOS 26.6.2, APFS, 200 files per row, same result within each row\n\n"
                    "How the files got their times                    whole-second   creation time equals\n"
                    "                                                 modification   modification time\n"
                    "written by a program                             none           none\n"
                    "cp -R, new times                                 none           none\n"
                    "cp -Rp, times kept                               none           all\n"
                    "bsdtar 3.5.3, packed and unpacked (see note)     none           all\n"
                    "UnZip 6.00 (Apple build), from a ZIP archive     all            all\n"
                    "openrsync (protocol version 29), rsync -rt       all            all\n"
                    "touch -t with a whole second (set by hand)       all            all\n\n"
                    "Note   The bsdtar row holds if the unpacking starts in a later second than the last write. In the same\n"
                    "       second, the creation time becomes the start of that second, before the modification time.",
            pitfall="Do not publish or report a result without its negative control. A sign that appears in all manipulated files looks convincing until somebody shows that it also appears in every file that came out of a ZIP archive.",
            check=q("In your test, a sign appears in all files whose time was set by hand and in none that a program wrote in place. The files in your case may come from a ZIP archive. What does the test still need?",
                    "A control group of files unpacked from a ZIP archive",
                    ["A larger group of files whose times were set by hand", "A second examiner who counts the same files once more", "A more accurate clock on the computer that runs the test"],
                    "The test has no group for the explanation that matters in the case. If unpacked files show the same sign, it cannot separate the two explanations. More files of a known kind and a second count only confirm what you already know.", 3),
            diagram=flow("An experiment with controls", "Six steps in order: the question and prediction, the same start state, the groups with their controls, a log written by a script, a blind reading, and a result that is tied to the tested builds.",
                         [("Question", "Prediction written before the test"), ("Start state", "Same snapshot for every run"), ("Groups", "Positive, negative and ordinary use"), ("Script", "Acts and writes the true log"), ("Blind reading", "Neutral names, key held back"), ("Result", "Valid for the tested builds")]),
        ),
        lesson(
            "The strength of evidence and how to report a conflict",
            [
                "A finding changes the balance between two explanations. The likelihood ratio says by how much. It is the probability of the finding if the first proposition is true, divided by the probability of the same finding if the second one is true. Take the rates of lesson 1. A file that shows the sign has the ratio 0.95 / 0.0333 = 28.5. The finding is 28.5 times more probable if the times were changed than if they were not. A ratio of 1 means that the finding does not help. The guideline on evaluative reporting (version 3.0) of the European Network of Forensic Science Institutes (ENFSI) contains an example of a verbal scale, where values above 10 and up to 100 give moderate support. Without a second proposition there is no ratio, and the value of the finding cannot be stated.",
                "Two mistakes are common. The first turns the sentence around, which the guideline calls transposing the conditional. The finding is 28.5 times more probable if the times were changed. This does not mean that a change is 28.5 times more probable than no change. That would also depend on how probable a change was before the finding, and this question belongs to the person who decides the case. The second mistake is to forget what the alternative is. The ratio of 28.5 compares changed files with a mixture of ordinary files. If the realistic alternative in your case is an unpacked ZIP archive, and unpacking leaves the same sign, the ratio is close to 1. The same finding then supports neither side.",
                "Combine findings with care. If two findings are independent under each proposition, you multiply their ratios, and two ratios of 28.5 would give 812. But a whole-second modification time and a whole-second access time that one command wrote are one finding, and multiplying them invents strength. Look for findings from different mechanisms, for example a time field, a record number and an entry on another machine. Say where your probabilities come from: measured rates, published data or your own judgement. Then vary them. With a false positive rate of 1 percent the ratio in our example is 95, with 10 percent it is 9.5. If the conclusion changes within that range, the reader has to know.",
                "When sources conflict, the conflict itself is a finding. Work through it in a fixed order. Compare the intervals, because two times may agree once resolution and clock error are included. Check what each field means and which tool read it. Check the clock models on both sides. Only then consider manipulation, together with its innocent alternatives. If the conflict remains, report both values with their sources, the explanations that you tested, and the ones that you could not test. Do not average two times, because the mean of a right and a wrong value is another wrong value. Do not drop the source that disturbs the picture. Say which source you trust more and why: independence, resistance to change, a tested clock.",
            ],
            example="Conflict: when did report.odt on the laptop get its present content?\n\n"
                    "EX-01  laptop, modification time of report.odt    2026-03-04 15:30:22 UTC\n"
                    "EX-05  supplier's system issues order 88-1042     2026-03-08 09:02:17 UTC   report.odt contains this number\n"
                    "EX-06  document server stores the same SHA-256    2026-03-09 10:11:48 UTC\n\n"
                    "1 Intervals   no overlap: 3 days 17 h 31 min 55 s between EX-01 and EX-05, clock errors below 2 s\n"
                    "2 Meaning     last write of the content, unless a program set the field; a second parser reads the same\n"
                    "3 Clocks      laptop compared with mail headers of 3, 5 and 9 March: 0.4 s fast, no change logged\n"
                    "4 Causes      time set by hand, or file saved on a computer with a wrong clock and copied with its time\n\n"
                    "Report   If the order number was not known before it was issued, the present content is not older than\n"
                    "         8 March, 09:02 UTC, and EX-01 does not show the last edit. How its time was set is open.",
            pitfall="Do not write that a file \"was manipulated\" when you mean that its times contradict another source. The contradiction is your finding. Manipulation is one of several explanations for it.",
            check=q("A report says: the likelihood ratio is 28.5, so a change of the times is 28.5 times more likely than no change. What is wrong?",
                    "The ratio compares the finding under two propositions, not the propositions",
                    ["The ratio must be converted into a percentage before anyone may interpret it", "The ratio must be above 100 before a report may mention a change of the times", "The false positive rate has to be zero before a ratio can be calculated"],
                    "The sentence transposes the conditional. How likely a change is also depends on everything else that is known in the case. A small false positive rate is no obstacle: it is the number below the line in the ratio.", 4),
        ),
    ],
    artifacts=[
        artifact("Filesystem timestamps", "Metadata of NTFS, ext4 and APFS, directory entries of FAT", "The times that the system or a program stored for the creation, change and access of a file.", "Programs can set them. Copying, unpacking and synchronising change them, each in its own way."),
        artifact("Records of clock changes", "Windows Security event 4616, logs of the time service, OLD_TIME and NEW_TIME in wtmp", "When a clock was set, from which value to which, and often by which account or service.", "Gradual corrections leave no jump. Older entries may have been overwritten."),
        artifact("External reference times", "Mail headers of outside servers, server logs, network captures", "The difference between the device clock and another clock at one moment.", "The other clock can be wrong too. One reference gives an offset and no rate."),
        artifact("Implicit order", "Record numbers, row identifiers, positions in a log that is only appended", "The order in which entries were written, without the use of any clock.", "It gives a sequence and no time. Numbers can restart, and entries can be deleted."),
        artifact("Time quality of the sender", "Element timeQuality in syslog messages (RFC 5424)", "Whether the sender considered its clock synchronised, and how accurate it believed it to be.", "It is a statement of the sender about itself. Many devices do not send it."),
        artifact("Validation data", "Your test script, its log, the key and the raw results", "How often a trace appears under conditions that you controlled.", "The result holds for the tested builds, settings and file types only."),
    ],
    note=case_note(
        "Can graduate students forge a disk image?",
        "Freiling and Hösch reported in 2018 on a sequence of experiments with graduate-level students. The task was to change a given disk image so that it looked as if a website had been visited and images had been downloaded in the past. Later, the same students had to separate their forgeries from originals in which the images really had been downloaded. During all parts of the experiment, the effort was recorded in project diaries. None of the forgeries was taken as an original. The effort to detect a forgery was consistently below the effort to create it, even in the worst case, where the person who changed the image had full control over the evidence. It generally took less effort to classify an original correctly than to classify a forgery correctly. The effort to build consistent false evidence increased when the control over the evidence decreased.",
        "The study used a clear task, known truth and recorded effort, so its result can be discussed. It concerns students and one scenario, and it gives no error rate for your case.",
        ("Freiling, Hösch: Controlled experiments in digital evidence tampering (Digital Investigation, 2018), abstract", "https://cris.fau.de/publications/203684156/"),
    ),
    challenge=challenge(
        "Work on the investigation The Conflicting Evidence Case without the guide. Treat every conflict as a finding. Before you open the second source, write down which result you expect from it under each explanation. Then model the clocks, test the model with a further reference point where the evidence offers one, and rank the sources by independence and by resistance to change.",
        [
            "Each clock has a model with offset, rate or step, its reference points and its uncertainty.",
            "Every sign of manipulation is listed with at least two innocent causes and the check that was made for each.",
            "No time was averaged, and no source was dropped without a reason in the report.",
            "The strength of the main finding is stated against a named alternative.",
            "Open conflicts are reported with the evidence that would resolve them.",
        ],
    ),
    practice=[
        q("A study reports a false positive rate of 2 percent for a sign on Windows 10 with NTFS. Your case concerns the memory card of a camera with exFAT. How do you use this rate?",
          "Not at all, and you write that no rate is known for these conditions",
          ["Unchanged, because the definition of the sign is the same on every filesystem", "Doubled, as a safety margin for conditions that the study did not cover", "Unchanged, with a note that the study went through a peer review"],
          "The rate belongs to the filesystem, the programs and the use that were tested. A safety factor without data is a guess, and peer review checks the study for its own conditions.", 1),
        q("The examiner who reads the test files also created them and knows which ones were changed. Which step improves the experiment most?",
          "Neutral names in random order, with the key kept by another person",
          ["A second reading by the same examiner on the following day", "A larger number of changed files in the same folders", "A report that states the experience of the examiner in years"],
          "Somebody who knows the answer finds it more easily. Blind reading removes this influence. Repeating the reading or adding files leaves the knowledge in place.", 3),
        q("One command set the modification time and the access time of a file to whole seconds. Each sign alone has a likelihood ratio of 28.5. Which value describes both signs together?",
          "About 28.5, because one action produced both signs",
          ["About 812, because the two ratios are multiplied", "About 57, because the two ratios are added", "About 14, because the two signs share their weight"],
          "Ratios are multiplied only for findings that are independent under each proposition. Here the second sign follows from the first, so it adds almost nothing. Ratios are never added.", 4),
    ],
    exam=[
        q("A laboratory tested a date parser on 40 independent sample files and found no error. The draft says that the error rate is zero. What do the data support?",
          "The rate for such files is below about 7 percent, at 95 percent confidence",
          ["The error rate is zero until somebody finds the first error", "The error rate is 1 in 40, because one error must be assumed", "No statement is possible before at least one error has occurred"],
          "With no error in n independent cases the upper limit is 1 - 0.05^(1/40) = 7.2 percent. Zero observed errors is information, but it is not a rate of zero, and it holds only for files like the tested ones.", 1),
        q("An examiner compared the clock of a laptop once, on the day of acquisition: 120 seconds fast. All entries of the last 60 days were moved by 120 seconds. What must the report add?",
          "The error on earlier days is unknown, because the clock was compared only once",
          ["Nothing, because one careful comparison describes a clock completely", "That 60 seconds would be better, because the error grew steadily from zero", "That entries older than 30 days must be deleted for lack of an offset"],
          "One comparison gives an offset for one moment. The clock may have drifted, or somebody may have set it on any of the 60 days. A second reference and the records of clock changes are needed before old entries can be corrected.", 2, covers="clocks-matter"),
        q("A model from two references predicts an offset of +29.9 s for 10 March. A mail header of that day gives +3.1 s. The readings are good to 0.5 s. What is the best next step?",
          "Look for a change of the clock and split the model there",
          ["Use the mean of both values, because each of them has an error", "Leave out the mail header, because two references outvote it", "Report an uncertainty of 27 seconds for the whole period"],
          "The difference is far larger than the reading error, so the assumption of one straight line is wrong, or the header has a clock problem of its own. A mean and a larger uncertainty hide the step. Two points always fit a line, so they cannot outvote a third.", 2, covers="clocks-matter"),
        q("In an experiment, the sign does not appear in the files that you changed yourself. What does this mean for the files in your case, which do not show the sign either?",
          "Nothing, because this test cannot detect a change of this kind",
          ["They were not changed, because changed files would show the sign", "They were not changed, because two tests gave the same result", "They were changed with the same tool, because the results agree"],
          "The positive control failed. The missing sign is therefore no argument for untouched files. Another trace is needed that does react to this kind of change.", 3, covers="absence-not-proof"),
        q("In your test, unpacking a ZIP archive leaves the same sign as setting the time by hand. The owner says that the file came from such an archive. What is the sign worth for the question of whether the time was set by hand?",
          "Almost nothing, because both explanations predict the sign equally well",
          ["A great deal, because the sign appears in every file that was set by hand", "A great deal, because statements by an owner do not count as evidence", "It cannot be discussed, because a likelihood ratio needs a large database"],
          "The likelihood ratio against this alternative is about 1. That the sign appears after setting by hand is only half of the comparison. The statement of the owner names an alternative that has to be tested, whether you believe it or not.", 4),
    ],
    sources=[
        ("ENFSI Guideline for Evaluative Reporting in Forensic Science, version 3.0", "https://enfsi.eu/wp-content/uploads/2016/09/m1_guideline.pdf"),
        ("NIST IR 8354: Digital Investigation Techniques, A NIST Scientific Foundation Review", "https://nvlpubs.nist.gov/nistpubs/ir/2022/NIST.IR.8354.pdf"),
        ("SWGDE 12-Q-001: Establishing Confidence in Digital and Multimedia Evidence Forensic Results by Error Mitigation Analysis", "https://www.swgde.org/documents/published-complete-listing/12-q-001-swgde-establishing-confidence-in-digital-and-multimedia-evidence-forensic-results-by-error-mitigation-analysis/"),
        ("NIST/SEMATECH e-Handbook of Statistical Methods: Confidence intervals for a proportion", "https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm"),
        ("RFC 5905: Network Time Protocol Version 4", "https://www.rfc-editor.org/rfc/rfc5905"),
        ("Microsoft Learn: Windows Time service tools and settings", "https://learn.microsoft.com/en-us/windows-server/networking/windows-time-service/windows-time-service-tools-and-settings"),
        ("Vanini and others: Strategies and Challenges of Timestamp Tampering (2024)", "https://arxiv.org/html/2501.00175v1"),
    ],
)
