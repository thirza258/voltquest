"""DF-316 Advanced Incident Reconstruction."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q, timeline

COURSE = course(
    "DF-316",
    summary="Rebuild an incident from several sources: separate what was recorded from what you infer, handle dependent logs and gaps, test competing hypotheses in a matrix, and write a reconstruction that shows its weak points.",
    objectives=[
        "Build an event table that keeps recorded entries, inferred events and their rules apart.",
        "Recognise sources that depend on the same clock, collector or original record.",
        "Decide with a coverage matrix whether a missing entry means anything.",
        "Compare competing hypotheses in a matrix and find the items that carry the result.",
        "Write a reconstruction that states a confidence for each step.",
    ],
    lessons=[
        lesson(
            "Records, entries and events",
            [
                "The courses DF-210 and DF-214 lead to a sequence of events. This course asks how much of such a sequence was recorded and how much you added yourself. Keep three things apart. A record is what a source wrote. A timeline entry is the normalised row that a tool makes from the record: a time, a source and a description. An event is what you believe happened. A 2025 survey of research on timeline-based event reconstruction recommends the same distinction and keeps the word event for the inferred action. The difference has practical weight. One login can leave five entries on three machines, and one entry, such as a changed modification time, can result from many different actions.",
                "Collect the events in a table with fixed columns. The first holds an identifier. The second holds a time interval in UTC, because a corrected time is never a point. It carries the resolution of the source and the uncertainty of the clock correction. A flow export lists network connections with their byte counts. If it gives only the minute, the interval is sixty seconds. If a server clock was 37 seconds slow, measured to within 2 seconds, 01:12:44 becomes 01:13:19 to 01:13:23. The next columns hold the status, the evidence reference with its line or record number, the clock that produced the time, and the system that first wrote the record. The last two decide later which entries may confirm each other.",
                "The status has two main values. An event is recorded when an entry states the action itself, for example a process start in a security log. It is inferred when you need a rule to get from the entries to the event. Write that rule next to the event, together with what would break it. Suppose an archive was completed on a server, and a flow from the same server then carried 3.1 percent more bytes than the archive holds. That the archive left the network is an inference. Its rule uses host, order and size. It breaks if the server sent another object of this size in the same window, so check the other flows before you keep the event.",
                "Do not begin with the complete timeline of every machine. Begin with anchors: events that are well supported and easy to date, such as a message that an outside mail server also logged. From each anchor, search outwards in a window that you can still read, for example ten minutes before and after. Then follow one identifying value at a time into the other sources: an account, an address, a file hash, a session number or a request identifier. Write down which value led you from one source to the next. This trail explains later why you looked at these machines and not at others. It also shows the limits of the search, because every value that you did not follow can hide a system that you missed.",
            ],
            example="ID  UTC, 12 March 2026   Event                                 Status    Evidence          Clock  Origin\n"
                    "R1  00:58:10 - 00:58:12  VPN session opens, account mapteam7   recorded  EX-01 line 4410   GW-01  GW-01\n"
                    "R2  01:13:19 - 01:13:23  Archive tool starts on FS-02          recorded  EX-03 rec. 88121  FS-02  FS-02\n"
                    "R3  01:26:05 - 01:26:09  Last write to survey.7z               recorded  EX-04 entry 5120  FS-02  FS-02\n"
                    "R4  01:27:00 - 01:41:59  FS-02 sends 4,034,112,512 bytes out   recorded  EX-06 flow 207    NF-01  NF-01\n"
                    "R5  01:27:00 - 01:41:59  survey.7z leaves the network          inferred  R3 and R4         -      -\n\n"
                    "Rule for R5: same host, starts after the last write, size fits (file 3,912,448,000 bytes, flow +3.1 %).\n"
                    "IPv4 and TCP headers alone add 2.7 % when each packet carries 1,460 bytes of data.\n"
                    "The rule breaks if FS-02 sent another object of this size between 01:27 and 01:42.",
            pitfall="Do not let the wording of a tool decide the status. A parser may print \"executed\" beside an entry that only shows that the system knew a file. Go back to the record, ask what the source wrote, and set the status yourself.",
            check=q("Four rows stand in an event table. Which one has to be marked as inferred and needs a written rule?",
                    "The archive survey.7z left the network in the flow that started after its last write",
                    ["The security log of FS-02 holds a process start at 01:12:44 by its own clock", "The gateway log holds a session of the account mapteam7 at 00:58", "The flow export holds a transfer of 4,034,112,512 bytes from FS-02 to an outside address"],
                    "Three rows repeat what one source wrote. The statement about survey.7z connects two entries by host, order and size. That connection can be sound, but it is your reasoning, so the table needs the rule and what would break it.", 1),
            diagram=flow("From record to explanation", "Five steps in order. A record becomes a timeline entry, entries lead to a recorded or inferred event, events form a sequence, and hypotheses explain the sequence.",
                         [("Record", "What the source wrote, with line or offset"), ("Entry", "Normalised row: interval, source, description"), ("Event", "Recorded, or inferred by a written rule"), ("Sequence", "Order from time and from cause"), ("Hypothesis", "One explanation of the whole sequence")]),
        ),
        lesson(
            "Dependence, order and gaps",
            [
                "Two entries confirm each other only if they could have been wrong separately. Look for three kinds of dependence. Entries with the same origin are copies: the security event on a host and its copy in the SIEM are one observation. Entries that passed the same collector share its faults, such as a wrong time zone setting or a filter. Entries stamped by the same clock agree about the time even when that clock is wrong. This is why the event table names the clock and the origin. To confirm that something happened, you need two origins. To confirm when it happened, you need two clocks. A domain controller checks the logins in a Windows network. Ten lines from it and from its log archive remain one origin and one clock.",
                "Entries from one clock share its error, so their order stands unless the clock was set back in between or the log writes them late. Between two clocks, compare intervals. If the intervals overlap, the times do not decide the order. Causes can. A server cannot receive a request before the client sends it, and the client cannot receive the reply before the server sends it. Each logged request and reply therefore limits the difference between the two clocks from both sides. Several pairs give several limits, and their common part is the best estimate, as long as the difference stayed constant. If the limits have no common part, a clock changed in between or you paired the wrong lines.",
                "Before you read meaning into silence, draw a coverage matrix: one row per source, one column per hour. Write into each cell whether the source was running, whether it was set to record this action, and whether it still holds the period. Logs rotate, agents crash, hosts are switched off, and some sources were never collected. Syslog over UDP can lose messages in transit without any notice, as RFC 5426 states. A missing entry has weight only where all three conditions are met and your search would find such an entry. Everywhere else you have a gap. A gap is a finding of its own, with a start, an end and a cause, and it belongs in the report. What happened inside it stays open.",
                "Some pairs of events stay undecided. Do not force them into a line. Write that both happened after one event and before another, and that their own order is open. Then ask whether an answer depends on it. If the question is whether data left the network before the account was locked, the order of transfer and lock matters, and a third source is worth the effort. If the question is which account was used, the order may not matter. A timeline program usually shows one sequence, because it sorts by a single value per row. Rows with equal or overlapping times then appear in an order that the sorting rule chose, and not the evidence.",
            ],
            example="Proxy PX-01 and application server AP-03 logged the same two requests, each with its own clock.\n\n"
                    "Request  PX-01 sends    AP-03 receives  AP-03 replies  PX-01 receives  AP-03 minus PX-01\n"
                    "1        10:15:02.110   10:17:31.402    10:17:31.655   10:15:02.701    148.954 s to 149.292 s\n"
                    "2        10:22:40.013   10:25:09.180    10:25:09.244   10:22:40.268    148.976 s to 149.167 s\n\n"
                    "Upper limit: received by AP-03 minus sent by PX-01    10:17:31.402 - 10:15:02.110 = 149.292 s\n"
                    "Lower limit: reply sent by AP-03 minus reply received  10:17:31.655 - 10:15:02.701 = 148.954 s\n"
                    "Common part: 148.976 s to 149.167 s. AP-03 was 149.07 s ahead of PX-01, plus or minus 0.10 s.\n"
                    "Assumption: the difference did not change between 10:15 and 10:23.",
            pitfall="Do not count one record twice because two tools show it. The original event on the host, the forwarded copy and the alert that was made from the copy are one observation with one clock. Three rows in the timeline do not make it three times as certain.",
            check=q("Two services on the same host log a deletion at 14:02:10 and at 14:02:11. What do these two entries confirm about the time?",
                    "The host clock showed about 14:02 both times, and whether it was right is still open",
                    ["The deletion took place at 14:02, because two services agree on it", "The host clock was right, because the entries differ by only one second", "The second service runs one second behind the first service on this host"],
                    "Both services read the same clock, so they would also agree if it were an hour wrong. A second clock, for example of a proxy or a domain controller, is needed to confirm the time.", 2, covers="clocks-matter"),
            diagram=timeline("One night with a gap", "A timeline of one night. The server log stops at half past one and starts again at ten past three. A large transfer falls into this gap and is known only from the flow records.",
                             [("00:00", "Server log, flow records and door system are recording", "data"), ("01:30", "The log agent on the server stops", "warn"), ("02:05", "Flow records show 4 GB leaving the server", "key"), ("03:10", "The agent starts again and the log continues", "warn"), ("06:00", "All three sources are recording", "data")]),
        ),
        lesson(
            "Competing hypotheses in a matrix",
            [
                "A sequence can usually be explained by more than one story. In Psychology of Intelligence Analysis (1999), Heuer describes a procedure for this problem, the analysis of competing hypotheses. Write the hypotheses across the top of a table and the evidence down the side. Choose hypotheses that exclude each other, include an innocent one, and let people with other views add to the list. The evidence includes assumptions, and also things that you expected and did not find. Then work row by row. Ask whether the item is consistent or inconsistent with each hypothesis, or says nothing about it. An item that fits every hypothesis has no diagnostic value, however impressive it looks. Move it to a separate list, so that a reviewer can see that you considered it.",
                "Now read down the columns and try to remove hypotheses. The most likely one is usually the one with the least evidence against it, and not the one with the most evidence for it. Support is easy to find, because most facts fit several stories. You can weight the inconsistent items: 2 for a direct record that is hard to explain away, 1 where another explanation is realistic. Items with the same origin count once, which is why the event table names it. The sums help you to sort and to discuss. They are not probabilities. Heuer warns that the matrix should not dictate the conclusion. It reflects your own judgement of the items, and that judgement can be wrong.",
                "Write down predictions before you search. Suppose hypothesis H3 says that a monthly job made the transfer. Then the log of the job shows a run, earlier months show transfers of a similar size, and the scheduler started the archive tool. Under H1, an outsider, none of these is expected. A prediction that was written first keeps you from reading a meaning into whatever turns up. It also tells you where to search, because the most useful source is the one for which the hypotheses predict different results. If an expected trace is missing, go back to the coverage matrix. The missing trace counts against a hypothesis only where the source was running, was set to record the action and still holds the period.",
                "The last check is sensitivity. Remove the strongest item and look at the table again. If the order of the hypotheses changes, your conclusion rests on that one item. Then test it: the clock behind it, the tool that read it, and the possibility that somebody created it on purpose. Do the same with your most important assumption, for example that only one person knew the password. In the report, say how all hypotheses stand, including those that you consider unlikely. Name the items that carry the result and the observation that would change your mind. A reader who receives new evidence can then see which part of your reasoning it touches.",
            ],
            example="H1 an outsider used account mapteam7   H2 its owner copied the data for work   H3 the monthly export job ran\n"
                    "C consistent (+ in DF-108), I inconsistent (- in DF-108), 0 says nothing. The weight counts only for I.\n\n"
                    "Item                                                           Weight  H1  H2  H3\n"
                    "E1 survey.7z was completed on FS-02 at 01:26                      0     C   C   C   no diagnostic value\n"
                    "E2 VPN session from a hosting network, first one in 90 days       1     C   I   0\n"
                    "E3 SIEM copy of E2                                                0     0   0   0   same origin as E2\n"
                    "E4 the remote shell service started the archive tool              2     C   C   I\n"
                    "E5 second login factor approved on the owner's phone              1     I   C   0\n"
                    "E6 the owner's laptop was off from 22:05 to 06:30 (its own log)   2     C   I   0\n"
                    "E7 the export job's log covers the night and shows no run         2     C   C   I\n"
                    "Sum of weights against                                                  1   3   4\n"
                    "The same sum without E6                                                 1   1   4\n\n"
                    "H1 leads only because of E6. Next steps: check the laptop's clock, ask about other devices of the owner.",
            pitfall="Do not collect support for the first explanation that comes to mind. If you notice that every new item seems to confirm it, ask how each item would look under the other hypotheses. Often it would look the same.",
            check=q("A finished archive on the server fits an outsider, the account's owner and a scheduled job equally well. How do you treat this item in the matrix?",
                    "Keep it on a separate list, because it cannot separate the three explanations",
                    ["Give it the highest weight, because it is consistent with every hypothesis", "Count it for the outsider, because the investigation began with that suspicion", "Delete it from the case file, because it does not point to anybody"],
                    "An item that every hypothesis predicts cannot help to choose between them. It stays documented, because a reviewer has to see that it was considered, but it adds no weight to any column.", 3),
        ),
        lesson(
            "Phase models, names and the written reconstruction",
            [
                "Models of attacks help you to ask questions. The Cyber Kill Chain uses ordered phases. MITRE ATT&CK lists tactics, the reasons for an action, and techniques, the ways to carry it out. Its FAQ says that the tactics are unordered and may not all occur in a single intrusion. Use such a model as a checklist. For each of the 15 enterprise tactics (version 20.2, December 2026), note where you looked, whether that source covered the time, and what you found. Do not use the model as evidence. An empty field shows that you found nothing, and the coverage matrix tells you what that is worth. The sentence \"the intruder must have moved to other hosts next\" is about the model and not about your case.",
                "Names are the second trap. A process called svch0st.exe draws attention, because it imitates the name of a Windows program. But a name is chosen by whoever created the file. It can hide something harmful, come from a test, or belong to a badly named tool. The reverse is also common: a program with an ordinary name does the damage. Before you write a technique into the report, show the behaviour that defines it. Look at the parent process, the command line, the path, the hash and signature of the file, and its connections. DF-303 and DF-304 show how to examine the file. If only the name is known, report the name and call the claim inconclusive.",
                "Write the reconstruction as numbered steps. Each step has its interval, its references and one of the four classes from DF-108, which you define at the start. Confirmed: independent evidence shows the step directly, so you need two origins. Supported: the evidence points this way, but another explanation remains possible, for example because there is one origin only or the step is inferred. Inconclusive: the evidence cannot decide. Contradicted: the evidence shows that the step is wrong. Rate each step as well as the whole story, because a chain is weaker than its links. As an illustration, let each of three steps hold with a probability of 0.8, given the steps before it. All three then hold together with 0.8 x 0.8 x 0.8 = 0.51. Finish with the gaps, the hypotheses that remain and a version number, because new evidence will change some steps.",
                "Treat the list of affected systems in the same way. Readers want two groups, affected and clean, but the evidence usually gives three. Some systems show traces of the incident. Some were examined and show none, and for these you name the sources and the period that you examined. The rest were not examined at all. The word clean hides the difference between the second group and the third. In the example below, nine of fourteen servers were collected. The report can say that these nine show no remote login by the account between 1 and 14 March. About the other five it can only say that their logs are missing. The same rule applies to accounts, cloud projects and backups.",
            ],
            example="Checklist (part)     Where we looked            Coverage             Result\n"
                    "Initial Access       VPN log, mail gateway      complete             session R1, person unknown\n"
                    "Persistence          services and tasks, FS-02  complete             nothing found\n"
                    "Lateral Movement     logs of 14 servers         9 of 14 collected    open, 5 servers missing\n"
                    "Exfiltration         flow export NF-01          complete             R4 recorded, R5 inferred\n\n"
                    "Report, step 4 (version 2)\n"
                    "FS-02 sent 4,034,112,512 bytes to 203.0.113.80 between 01:27 and 01:42 UTC. Supported: EX-06, flow 207.\n"
                    "The transfer contained survey.7z. Supported: inference R5 from EX-04 and EX-06, rule in annex B.\n"
                    "The owner of account mapteam7 started the transfer. Inconclusive: see hypotheses H1 and H2.",
            pitfall="Do not close a gap with a typical attack. The reader cannot see which sentence came from the evidence and which one from your experience. If the first access is unknown, write that it is unknown and name the sources that could still show it.",
            check=q("The draft of a report says that persistence was established, because intrusions include it. No trace of it was found. What should replace this sentence?",
                    "Where you searched, how complete that was, and that nothing was found",
                    ["The same sentence with a lower confidence, since the model is accepted", "No sentence at all, because a phase without traces is not mentioned", "A list of the persistence techniques that are reported most often"],
                    "The model gives you the question, not the answer. The reader needs the search, its coverage and its result. Leaving the topic out would hide that you looked, and a list of typical techniques says nothing about this case.", 4),
        ),
    ],
    artifacts=[
        artifact("Host security and system logs", "Windows event logs, the Linux journal, authentication logs", "Logins, process starts and service changes in the order in which one host recorded them.", "One origin and one clock per host. A copy in a SIEM adds no second witness."),
        artifact("Gateway and identity records", "VPN gateways, domain controllers, identity providers", "Sessions, accounts and source addresses as seen by a second system with its own clock.", "They name an account and an address. The person and the device behind them stay open."),
        artifact("Network flow records", "NetFlow or IPFIX exports, firewall session logs", "Start, end, addresses, ports and byte counts of transfers, independent of the clocks of the hosts.", "They hold no content. Long transfers can be split into several records, and sampling can miss small ones."),
        artifact("Memory image", "Captured RAM of a running system", "Processes, their parents, command lines and connections at the moment of capture.", "It shows one moment. Earlier processes may be gone, and a process name identifies nothing by itself."),
        artifact("Cloud audit events", "Audit log of the provider, access logs of object storage", "API calls with account, source address and a time from the clock of the provider.", "Some event types are recorded only when they were switched on. Retention is limited."),
        artifact("Coverage matrix", "Your own working paper: one row per source, one column per period", "Which sources were recording in each hour, which were silent, and why.", "It is only as good as your knowledge of the logging settings at that time."),
    ],
    note=case_note(
        "A leading hypothesis that had to be revised",
        "In September 2023 Microsoft published how it believed an intruder had acquired a signing key for consumer accounts. The key had been used to forge tokens for Outlook Web Access and Outlook.com. According to this version, the crash of a signing system in April 2021 had produced a crash dump that contained the key. The dump had been moved from an isolated production network to a debugging environment on the corporate network. The intruder later compromised the corporate account of an engineer with access to it. The report named a gap: because of log retention policies there were no logs with specific evidence of the theft, so this was called the most probable mechanism. In March 2024 Microsoft updated the text. No crash dump with the affected key material had been found, and the role of a race condition was corrected. The leading hypothesis remained that operational errors had let key material leave the secure environment, and that it was then accessed in a debugging environment through a compromised engineering account.",
        "The first report named the missing logs and called its explanation of the theft the most probable one. But it stated the key in the crash dump as a finding, and the update could not support this step. Give every step a status of its own.",
        ("Microsoft Security Response Center: Results of Major Technical Investigations for Storm-0558 Key Acquisition", "https://www.microsoft.com/en-us/msrc/blog/2023/09/results-of-major-technical-investigations-for-storm-0558-key-acquisition"),
    ),
    challenge=challenge(
        "Work on the investigation Compromised Infrastructure without the guide. Its evidence comes from multiple sources: memory snapshots, Windows and Linux logs, cloud audit trails, container logs, network traffic, browser artifacts and application databases. Begin with the coverage matrix and the clock of every source. Build the event table before you write any narrative, and test at least three competing hypotheses.",
        [
            "Every event in the table is marked as recorded or inferred, and each inference has a written rule.",
            "Every source has a documented clock difference with its uncertainty, or a note that it is unknown.",
            "Dependent entries are marked, and no claim counts the same origin twice.",
            "A matrix compares at least three hypotheses, one of them innocent, and names the item that carries the result.",
            "Gaps are listed with start, end and cause, and no gap is filled from a phase model.",
        ],
    ),
    practice=[
        q("A client logs that it sent a request at 09:00:10.2. The server logs its arrival at 09:00:09.7. Both logs are in UTC. What does this pair show?",
          "The server clock is at least 0.5 s behind the client clock",
          ["The server clock is exactly 0.5 s behind the client clock", "The client clock is at least 0.5 s behind the server clock", "The request reached the server before the client sent it"],
          "The arrival must be later than the sending in real time, so the server clock is behind. The time on the network is unknown and would make the difference larger. The pair therefore gives a limit and not an exact value.", 2, covers="clocks-matter"),
        q("Your matrix explains a large transfer by two different intruders. Which third hypothesis improves it most?",
          "A backup or export job that uses the same account and keeps its own log",
          ["A third intruder with a different motive and the same access", "A general suspicion that something unusual happened that night", "Any explanation that agrees with all items on the list"],
          "A useful hypothesis predicts something that the others do not. An ordinary job would leave its own log, a schedule and earlier runs, so it can be tested. A vague hypothesis, or one built to fit every item, cannot be refuted.", 3),
        q("A reconstruction has nine steps. Two of them are inferences from a single source. The report ends with \"Overall confidence: high\". What is the better form?",
          "A rating for each step, with the two weak steps named",
          ["The same sentence with a figure, for example 85 percent", "The rating of the strongest step, because it carries the others", "No rating at all, because readers have to judge that themselves"],
          "The reader has to see where the chain can break. One word for nine steps hides the two weak ones, and a figure without a basis only looks more precise.", 4),
    ],
    exam=[
        q("A switch logs only hours and minutes, in UTC. Its clock was 90 seconds fast, measured to within 5 seconds. An entry says 08:14. Which interval belongs in the event table?",
          "08:12:25 to 08:13:35",
          ["08:15:25 to 08:16:35", "08:12:25 to 08:12:35", "08:12:30 to 08:12:30"],
          "The entry covers 08:14:00 to 08:15:00. A fast clock shows a later time, so you subtract 90 seconds and get 08:12:30 to 08:13:30. The uncertainty adds 5 seconds on both sides. The other intervals add the error instead of removing it, or forget the resolution.", 1, covers="clocks-matter"),
        q("Three rows support one login: the event on the host, its copy in the SIEM, and an alert that the SIEM made from this copy. How many independent origins confirm the login?",
          "One, because the copy and the alert derive from the same record",
          ["Three, because each row has its own identifier", "Two, because the SIEM is a separate system with its own storage and clock", "None, because a log entry can never confirm a login"],
          "If the record on the host is wrong, the copy and the alert are wrong too. The separate storage helps against later changes on the host, but it adds no second observation of the login.", 2),
        q("The proxy log shows no upload during the night in question. The server network did not use the proxy, and the log holds only seven days. What follows for the hypothesis that data left the network?",
          "It stays open, and sources that cover the path of the server network have to decide",
          ["It is refuted, because the proxy would have recorded every upload", "It becomes a little less likely, and the silence counts as weak evidence against it", "It is confirmed, because a bypassed proxy shows that somebody wanted to hide"],
          "The proxy could not have recorded this traffic, and the period may have been overwritten. An entry can only be missing where one was possible. Treating the silence as weak evidence repeats the same mistake with a smaller number.", 2, covers="absence-not-proof"),
        q("The leading hypothesis has a weight of 1 against it, the next one 3. Without one item, both have 1. What do you do?",
          "Test that item again and report that the order depends on it",
          ["Report the leader as confirmed, because its sum is lower", "Delete the item, because one item must never decide between hypotheses", "Raise the weight of this item until the order is stable"],
          "The conclusion rests on one item, so its clock, its tool and its origin need a second look, and the reader has to know. Changing weights to obtain a stable order turns the method around.", 3),
        q("A process list from a memory image contains svch0st.exe. Its path, parent process and file have not been examined. Which classification is right for the claim that malware was running?",
          "Inconclusive: the name is only a reason to look closer",
          ["Confirmed: the name imitates a well-known Windows process", "Contradicted: real malware would use the correct spelling", "Supported: ATT&CK describes such names as a known technique"],
          "The spelling is suspicious, and an examiner should follow it. The claim concerns behaviour, and nothing about behaviour is known yet. A technique in a catalogue describes what others have done and is no evidence for this process.", 4, covers="name-not-malware"),
    ],
    sources=[
        ("Heuer: Psychology of Intelligence Analysis, chapter 8, Analysis of Competing Hypotheses", "https://www.cia.gov/resources/csi/static/Psychology-of-Intelligence-Analysis.pdf"),
        ("Breitinger, Studiawan, Hargreaves: SoK, Timeline based event reconstruction for digital forensics (2025)", "https://arxiv.org/html/2504.18131v1"),
        ("NIST SP 800-86: Guide to Integrating Forensic Techniques into Incident Response", "https://csrc.nist.gov/pubs/sp/800/86/final"),
        ("RFC 5426: Transmission of Syslog Messages over UDP", "https://www.rfc-editor.org/rfc/rfc5426"),
        ("MITRE ATT&CK: Frequently asked questions", "https://attack.mitre.org/resources/faq/"),
    ],
)
