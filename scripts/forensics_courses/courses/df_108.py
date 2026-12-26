"""DF-108 Digital Investigation Methodology. Running example: roof vents of a greenhouse; all logs are teaching data."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q, timeline

COURSE = course(
    "DF-108",
    summary="Turn a request into a question, set up rival hypotheses, design tests that can fail, correlate independent sources in UTC, and keep investigative notes in which every claim has a defined class and confidence.",
    objectives=[
        "Rewrite a request as a question about events and list rival hypotheses before the first search.",
        "Separate observations, inferences and assumptions in your notes.",
        "Derive tests that can fail and decide whether a missing record means anything.",
        "Correlate records from independent sources after converting their times to UTC.",
        "Keep investigative notes and classify each claim with defined terms.",
    ],
    lessons=[
        lesson(
            "From a request to rival hypotheses",
            [
                "An investigation begins with a question that somebody asks. Its wording decides what you search for and when you can stop. 'What happened to the greenhouse?' has no end. 'Why did the roof vents of greenhouse 3 open in the night of 1 to 2 July 2026?' names an object, an event and a period. Write down the question, the person who asked it, the date, and the systems you are allowed to examine. The limits of the task belong in the same note, because they later explain what you did not look at. If the question already contains its answer, rewrite it. 'How did the gardener sabotage the greenhouse?' assumes a person, an act and a motive before anybody has opened a log.",
                "A hypothesis is a possible explanation that can turn out to be wrong. Write down several before you look at the data. Rivals for a digital event usually come from five directions: a person with permission, a person who used the access of somebody else, an automatic process, a fault such as a restart, and an error in the record itself. Keep a hypothesis on the list while it is only unproven. Unproven means that nothing supports it yet. Disproved means that evidence contradicts it. If you remove an explanation because you have no evidence for it, you will not look for that evidence.",
                "Keep three kinds of statement apart. An observation repeats what a record contains: the controller log holds the entry 2026-07-02 00:41:20 vents=open. An inference is what you conclude from it: the vents opened shortly after midnight. An assumption is what has to be true for the inference to hold: the clock of the controller was right, and the entry is written when the motor moves. Give each kind its own line in your notes. When an assumption fails later, you see at once which conclusions depend on it. The observation remains, because another person can open the same file and read the same line.",
                "From here the work runs in a cycle. A hypothesis leads to a prediction, the prediction to a test, and the result changes the list. NIST SP 800-86 describes the aim as a methodical approach that reaches a conclusion from the available data or determines that no conclusion can yet be drawn. The second outcome is a result as well. It tells the client which question is still open, and you can add which record would be needed to close it.",
            ],
            example="""
Question     Why did the roof vents of greenhouse 3 (GH3) open in the night of 1 to 2 July 2026?
Asked by     Manager of the garden, 2 July 2026, 09:30 (UTC+07:00)
Allowed      Controller of GH3, app server, gate log, data logger on the plant table
Not allowed  Private phones of the staff

Hypotheses, written before the first look at the data
H1  Somebody sent the command with the app.
H2  The temperature rule opened the vents. Its limit is 30.0 degrees C.
H3  The controller restarted and opened the vents during its start.
H4  Somebody used the switch on the wall.
H5  The vents did not open at that time. The log or its clock is wrong.

Observation  The controller log holds the entry 2026-07-02 00:41:20 GH3 vents=open
Inference    The vents of greenhouse 3 opened at about 00:41 local time.
Assumptions  The clock was right. The entry is written when the motor moves.""",
            pitfall="The first story that fits is comfortable, and every new record then seems to confirm it. If your list holds a single hypothesis, stop and write at least two rivals before you open the next file.",
            check=q("A manager writes: 'Find out how Noor deleted the customer table.' Which question do you put into your plan?",
                    "When did the table disappear, and through which account or process?",
                    ["Which commands did Noor use to remove the customer table from the server?", "Did Noor remove the table by mistake or on purpose?", "Why did nobody stop Noor from deleting the table?"],
                    "The request assumes that a person deleted the table and that this person is known. The other three questions keep that assumption, so a faulty script or another account would never be examined.", 1),
            diagram=flow("The cycle of an investigation", "Six steps in order: the question leads to several hypotheses, each hypothesis to a prediction, then come the test, the note and the decision, which either answers the question or starts the cycle again.",
                         [("Question", "Object, event, period, limits"), ("Hypotheses", "Several rivals, one of them automatic"), ("Prediction", "What must be found if it is right"), ("Test", "Search that can fail"), ("Note", "Command, result, empty results too"), ("Decision", "Answer, open question or next cycle")]),
        ),
        lesson(
            "Tests, and what an empty result means",
            [
                "A test starts with a prediction. Ask what you must find if the hypothesis is right, and what you must find if it is wrong. If the temperature rule opened the vents, the temperature log must show at least 30.0 degrees shortly before 00:41. That sentence can fail, so it is a test. Write it down before you search, because a prediction written afterwards tends to describe what you found. Some records fit every explanation. The entry vents=open is expected whether a person, a rule or a restart moved the vents, so it says nothing about the cause. Look for a record that would be different under two hypotheses.",
                "Try to disprove your explanations. Richards Heuer, who developed the analysis of competing hypotheses, gives the reason: information that agrees with one explanation may agree with others too, while a single clear contradiction can be enough to reject one. A table helps. Put the hypotheses into columns and the evidence into rows, and mark each cell with plus, minus or zero. Read the minus signs first. A row with the same sign in every column does not help you to decide. Examine a decisive contradiction a second time before you rely on it, since a wrong device, a wrong day or a misread field produces a minus as well.",
                "A missing record is evidence only under conditions. Check four points. Did the system write a record for this kind of event with the settings it had? Did the record still exist when the data was copied, or had older entries been removed? Does your copy cover the device and the period? Would your search have found the record, which you test by searching for an entry that you know exists? If one answer is no or unknown, the empty result says nothing about the event. If all four are yes, the missing record speaks against the event, and you report exactly that: no entry in this log for this period. It still does not exclude a way that leaves no entry, such as a door without a reader.",
                "You can also test how a system behaves. In the greenhouse, two people press the switch on the wall at a noted time and then read both logs. The controller writes vents=open, and the app server writes nothing. Now you know that the entry of the controller cannot separate the switch from the app, while an entry of the server can. Make such a test after the evidence has been copied, with the permission of the owner or on a second device of the same type. Note the software version and the settings, because the result is valid for these and perhaps not for others.",
            ],
            example="""
Signs:  + expected if the hypothesis is true    - speaks against it    0 says nothing    ? unknown

Evidence                                                    H1 app  H2 rule  H3 restart  H4 switch
E1  controller log: vents=open at 00:41:20                    +        +         +           +
E2  temperature 23.9 at 00:30 and 24.1 at 00:40,              0        -         0           0
    the rule needs 30.0
E3  running time of the controller at 09:30: 41 days          0        0         -           0
E4  gate log: last badge out 19:05, next badge in 06:50       0        0         0           ?

Reading
E1 has the same sign in every column. It shows an event and not its cause.
E2 speaks against H2. E3 speaks against H3.
E4 would speak against H4, but the side door of the greenhouse has no reader, so the mark stays open.
H5, an error in the log, needs a source that does not depend on the controller.
Next test: H1 predicts a command for GH3 in the log of the app server. H4 predicts none.""",
            pitfall="Do not count the plus signs. Ten records that fit your favourite explanation may fit its rivals just as well. Search for the one record that only one explanation predicts.",
            check=q("A folder is missing on a file server, and the log of the server holds no entry about a deletion. What must you know before this speaks against a deletion?",
                    "Whether the server was set to log deletions at that time",
                    ["Whether the folder was important enough to be deleted", "Whether the other folders on the server are complete", "Whether the log has the usual size for a server of this type"],
                    "Many servers record deletions only after an administrator has switched this kind of logging on. Without the setting the log looks the same in both cases. The value of the folder, the other folders and the size of the log do not tell you whether an entry was to be expected.", 2),
        ),
        lesson(
            "Correlation and independent sources",
            [
                "To correlate means to connect records from different sources that belong to the same event. You need something that they share: an account, a device number, a network address, a hash value, a message number or a time. SP 800-86 describes such a chain. A network sensor links an event to a computer, and the audit log of that computer, its record of logins and other security events, links the event to an account. A shared identifier is stronger than a similar time, because it does not depend on two clocks. If the time, the device and the action agree but no common number exists, write that down. It decides later how strong your claim can be.",
                "Before you compare times, bring them to one standard. UTC is the usual choice, because it has no summer time and is the same everywhere. The controller writes local time with an offset of seven hours, written as UTC+07:00. Its entry 2026-07-02 00:41:20 becomes 17:41:20 UTC on the day before, 1 July. The date changes together with the hour. An examiner who searches the server log at 17:41 on 2 July finds nothing, or finds the wrong event. Write date, time and offset in every note. How to measure a clock that runs wrong is a subject of the course Timeline Reconstruction.",
                "Two sources support each other only if they are independent. Ask where each record comes from. The app shows a history page, sends a monthly PDF and offers an export, but all three read the same database. An error in that database appears in all three, so they are one source in three forms. The same is true for a log and its backup. The data logger on the plant table has its own sensor, clock and battery. When it shows a jump in humidity between 00:40 and 00:50, it supports the controller in a way that the app cannot. Ask for each source which device wrote it, from which input, with which clock, and who was able to change it.",
                "Two events that stand close together need not be cause and effect. Estimate how often such a neighbour appears by chance. If the app server received four commands during that night, a command for the right device two seconds before the vents opened is a strong match. On a server that handles 1,800 commands an hour there is one every two seconds on average, so almost every event has a neighbour. Then ask what the match offers beyond the time: the same device, the same action, the right order. An effect that appears before its supposed cause points to an error in a clock or in the explanation.",
            ],
            example="""
Entries as the devices wrote them
controller   (UTC+07:00)  2026-07-02 00:41:20 GH3 vents=open
data logger  (UTC+07:00)  2026-07-02 00:40 humidity=71    2026-07-02 00:50 humidity=93
app server   (UTC)        2026-07-01T17:40:55Z login account=gardener2 from=198.51.100.23
                          2026-07-01T17:41:18Z command=7731 device=GH3 vents=open account=gardener2

One list in UTC
2026-07-01 17:40:00  data logger  humidity 71 percent
2026-07-01 17:40:55  app server   login gardener2 from 198.51.100.23
2026-07-01 17:41:18  app server   command 7731 for GH3, vents=open, account gardener2
2026-07-01 17:41:20  controller   vents=open
2026-07-01 17:50:00  data logger  humidity 93 percent

Reading: same device, same action, right order, two seconds apart. The controller did not store the
command number, and nobody has compared the two clocks yet. Both points belong in the notes.""",
            pitfall="Agreement between copies feels like confirmation. A dashboard, a report and an export from one database repeat each other, including every error. Count devices and inputs, not documents.",
            check=q("A finance program shows that an export was made at 14:05. Which record confirms this best?",
                    "The log of a separate network device with a download of the same size at 14:05",
                    ["The activity report that the finance program sends by e-mail every evening", "A screenshot of the history page of the finance program, made by the manager", "The same history entry in the backup that was made in the following night"],
                    "The network device wrote its entry from its own observation. The report, the screenshot and the backup all repeat the record of the finance program, and they would repeat a mistake in it too.", 3),
            diagram=timeline("One event in three sources", "Five entries in UTC on 1 July 2026: humidity 71 percent, login, command 7731, vents open two seconds after the command, and humidity 93 percent nine minutes later.",
                             [("17:40:00", "Data logger: humidity 71 percent", "data"), ("17:40:55", "App server: login gardener2", "data"), ("17:41:18", "App server: command 7731, vents open", "key"), ("17:41:20", "Controller: vents open", "key"), ("17:50:00", "Data logger: humidity 93 percent", "data")]),
        ),
        lesson(
            "Notes, bias and words for confidence",
            [
                "Investigative notes are written while you work and not at the end of the day. SWGDE asks examiners for contemporaneous notes, which means notes made at the time of the work. An entry needs the time with its zone, the item, the exact command or filter, the tool version and the result. Write down empty results and failed attempts as well. The next person would otherwise repeat them, and a search without a hit is part of the basis of your conclusion. Correct a mistake with a new entry that refers to the old one. A note that was changed silently is no longer a record of what you did.",
                "Confirmation bias is the habit of noticing what fits your expectation and giving little weight to what does not. It is not a matter of honesty. In a study published in 2021, 53 digital forensics examiners analysed the same evidence file. Some of them had received background information that suggested guilt or innocence. This information affected their observations, and the consistency between the examiners was low. You can reduce the effect. Write hypotheses and predictions first. Ask only for the background that the task needs. Let a second person examine the decisive item before that person hears your conclusion.",
                "Words such as probably mean different things to different readers. Use few terms and define them. In this academy a claim is confirmed when independent evidence shows it directly. It is supported when the evidence fits and points this way but another explanation remains possible. It is inconclusive when the available evidence cannot decide it, and contradicted when the evidence shows that it is wrong. The confidence level is low, medium or high. It answers another question: how firmly do the sources carry this judgement? Their number, their independence and their condition count. For an inconclusive claim it says how sure you are that the evidence cannot decide.",
                "Make a separate claim for each step from the event to the person. That the vents opened is one claim. That a command from the account gardener2 opened them is a second one. That the owner of the account sent the command is a third, and the server log cannot show it, because other people may know the password. The work ends when the question is answered or when the records within your task cannot decide it. In both cases write down what would change your conclusion, for example a list of the devices on which this account was in use.",
            ],
            example="""
Notes of examiner NW. All times UTC+07:00.
2026-07-03 09:14  Item E-04, server.log. SHA-256 calculated, same value as in the evidence list.
2026-07-03 09:20  Test of H1. Prediction: a command for GH3 close to 2026-07-01 17:41 UTC.
                  Filter: device=GH3, 2026-07-01 12:00 to 2026-07-02 00:00 UTC. One line, command 7731.
2026-07-03 09:31  Looked for a schedule that uses gardener2. None found. The server does not record
                  schedules that were deleted, so this result is weak.
2026-07-03 09:40  Correction to 09:20: the filter started at 12:05 UTC. Repeated from 12:00, same result.

Claim                                                 Class, confidence    Because
The vents of GH3 opened at about 00:41 on 2 July.     confirmed, high      controller and data logger agree
Command 7731 from the account gardener2 opened them.  supported, medium    switch possible, clocks unchecked
The owner of the account sent command 7731.           inconclusive, high   the server knows only accounts
The temperature rule opened the vents.                contradicted, high   24.1 at 00:40, limit 30.0""",
            pitfall="A complete story hides its gaps, and the reader takes every sentence as equally strong. Do not raise the class of a claim because the story needs it. Write the open point next to the claim.",
            check=q("On Wednesday you notice that your note of Monday names the wrong file. What do you do?",
                    "Add a new entry with today's date that names the error and the correct file",
                    ["Replace the wrong name in the note of Monday, because notes must be correct", "Delete the entry of Monday and write it again with the original time", "Leave the note as it is, because the report will name the correct file"],
                    "The notes show what you did and when you knew it. A silent change makes the note of Monday claim something that it did not say on Monday. If you leave the error without a comment, the next reader examines the wrong file.", 4),
        ),
    ],
    artifacts=[
        artifact("Request and scope", "First page of the case folder: e-mail, form or minutes of the first conversation", "Which question was asked, by whom and when, and which systems you may examine.", "It often contains an assumption about the cause or about a person. It is a request and not evidence."),
        artifact("Table of hypotheses and evidence", "Your case notes, with a date for each version", "Which explanations were considered, what each one predicts and what speaks against it.", "The signs are your judgement. The table cannot show a hypothesis that nobody wrote down."),
        artifact("Investigative notes", "Bound notebook, or a file with time stamps in the case folder", "What was done to which item, when, with which tool and with which result, including empty results.", "They show only what was written. Notes made days later from memory are weaker and have to say when they were made."),
        artifact("Records of automatic actions", "Schedules, rules and service logs of the examined system", "Whether a program could have caused the event without a person at that moment.", "A person created the schedule at some time, and a schedule that was deleted may leave no entry."),
        artifact("Physical access records", "Badge readers, visitor lists and alarm systems", "When a badge or a code was used at a particular door.", "The reader records the badge and not its carrier. Doors without a reader and people who enter together are missing."),
        artifact("Reference test", "Second device of the same type and version, or the original system after the evidence was copied", "Which records an action writes, and which it does not write.", "It is valid for this version and these settings. It shows what can happen and not what happened."),
        artifact("Common event list", "Table in the case folder with source, original time, offset and UTC", "The order of events from several sources and the gaps between them.", "It inherits every clock error and every wrong offset. Neighbours in the list need not be cause and effect."),
    ],
    note=case_note(
        "An outage that looked like an attack",
        "On 18 November 2025 at 11:20 UTC the network of Cloudflare began to fail, and people who opened the sites of its customers saw an error page. The company published its own analysis. It writes that it first wrongly suspected a very large denial-of-service attack. Two observations fitted this idea. The systems recovered for a while and then failed again, which is unusual for an internal error. The status page of the company also went down, although it runs completely outside its infrastructure. That was a coincidence. The real cause was a change of database permissions at 11:05. A query then returned duplicate rows, a configuration file doubled in size, and the software that read the file had a limit below that size. The recovery had a reason too: the file was generated every five minutes, and at first only a part of the database cluster produced the bad version. At 14:24 the team stopped new files and saw systems recover with the old version of the file. Core traffic was largely normal by 14:30.",
        "Both observations were true, and both fitted more than one explanation. What decided was a cause that also explained the pattern of recovery, and a test with the old version of the file.",
        ("Cloudflare: outage on November 18, 2025", "https://blog.cloudflare.com/18-november-2025-outage/"),
    ),
    challenge=challenge(
        "Work on the investigation The Browser Trail without the guide. Before you open the first record, write down the question and at least three hypotheses, one of which needs no person at the keyboard. Give each hypothesis one prediction that could fail. Then run the tests, keep notes with times, and classify every claim of your result.",
        ["At least three hypotheses were written before the first search, and the note shows its time.", "Each hypothesis has a prediction that could fail and the result of its test.", "At least one search without a hit is judged with the four conditions for missing records.", "Every claim that is called confirmed names two sources and says why they are independent.", "The claim about the account and the claim about the person are separate.", "The notes say which further record would change the conclusion."],
    ),
    practice=[
        q("Which of these sentences is an observation?",
          "Line 88 of the log reads: 21:14:03 user=ops action=restart",
          ["The operator restarted the server at 21:14", "The server had a problem during the evening", "The restart was planned, because nobody complained about it"],
          "An observation repeats the record, and another person can check it by opening the same line. The other sentences add something: a person behind the account, a reason for the restart, or a plan.", 1),
        q("Photos are missing on a tablet. Hypothesis one: a person deleted them. Hypothesis two: a clean-up rule deleted them. Which finding helps to decide?",
          "The rule removes photos after 30 days. Some missing ones were 4 days old",
          ["The folder held 212 photos last week. Today it holds only 87 photos", "The tablet was in normal use by its owner during the whole week", "The missing photos could still be opened on the tablet last month"],
          "Only the age of the photos is different under the two hypotheses: the rule would not have touched photos of 4 days. A smaller number, normal use and photos that existed last month are expected in both cases.", 2),
        q("A colleague will repeat your analysis of the decisive log. What do you tell the colleague at the start?",
          "The question, the item and the period, but not your conclusion",
          ["The question, the item, the period and also your conclusion", "Nothing at all, so that the colleague chooses the question alone", "The opinion of the client and the entries that matter most"],
          "A second examination is worth more when it can reach another result. Your conclusion or the opinion of the client would steer the view of the colleague, and without question and item the colleague cannot examine the same thing.", 4),
    ],
    exam=[
        q("A web shop sent 300 empty order confirmations at 04:00. The owner suspects a former employee and asks you to prove it. What is the best first step?",
          "Write down further explanations, for example a scheduled job or a fault",
          ["Examine the old accounts of the employee and the last login of each one", "Wait for a second event, because a single event cannot be investigated", "Ask the employee for a written statement about the night in question"],
          "The hour and the number also fit an automatic job, so this explanation needs a test as well. If you start with the accounts of one person, you collect only records about that person. A single event leaves records too, and questions to a person come after them.", 1),
        q("A door was perhaps opened on Saturday at 02:00. The export of the alarm system holds no entry for this door. The manual says that the door contact is logged only while the alarm is armed. What can you state?",
          "The export decides nothing until you know whether the alarm was armed",
          ["The door stayed closed, because the export holds no entry for it", "The door was opened, and somebody removed the entry from the export", "The export is unusable as evidence for the whole weekend"],
          "A missing entry speaks against an event only if the system would have written it. If the alarm was not armed, the export looks the same with an open and with a closed door. The missing entry is no sign of manipulation either, and other entries of the export can still be used.", 2, covers="absence-not-proof"),
        q("A dashboard, a sales report and a monthly PDF all show 412 downloads for 3 May. All three are built from the database table stats. How do you count these sources?",
          "As one source, because all three read the same table",
          ["As three sources, because they are three separate documents", "As two sources, because the PDF is fixed and the others are live", "As no source, because a number from a database is not evidence"],
          "An error in the table would appear in all three forms, so they cannot confirm each other. The table itself is evidence, but a second source has to come from another device or another input, for example the log of the web server.", 3),
        q("A camera recorder at UTC+07:00 wrote the entry 2026-03-09 03:20. A firewall writes its log in UTC. Which moment do you look for in the firewall log?",
          "2026-03-08 20:20",
          ["2026-03-09 10:20", "2026-03-09 20:20", "2026-03-08 03:20"],
          "Local time minus the offset gives UTC. 03:20 minus seven hours is 20:20 on the previous day. Adding the offset gives 10:20. The other two options change either the hour or the date and forget the other part.", 3),
        q("Two independent logs show that the account ward-4 exported a list at 15:10. Five people know its password. Claim: the person on duty made the export. How do you classify this claim?",
          "Inconclusive, because the logs name an account that five people share",
          ["Confirmed, because two independent logs show the export at the same time", "Contradicted, because a shared password shows that another person did it", "Supported with high confidence, because the person on duty was in the building"],
          "The export through the account is confirmed. The claim about the person is a different one, and neither log records who typed the password. A shared password does not show that somebody else acted, and presence in the building fits other people as well.", 4),
    ],
    sources=[
        ("NIST SP 800-86: Guide to Integrating Forensic Techniques into Incident Response", "https://csrc.nist.gov/pubs/sp/800/86/final"),
        ("SWGDE: Best Practices for Computer Forensic Examination (2018)", "https://www.swgde.org/wp-content/uploads/2024/05/2018-07-11-SWGDE-Best-Practices-for-Computer-Fo.pdf"),
        ("R. J. Heuer: Psychology of Intelligence Analysis, chapter 8, Analysis of Competing Hypotheses", "https://www.cia.gov/resources/csi/static/Psychology-of-Intelligence-Analysis.pdf"),
        ("N. Sunde and I. Dror (2021): A hierarchy of expert performance applied to digital forensics", "https://doi.org/10.1016/j.fsidi.2021.301175"),
    ],
    python=[],
)
