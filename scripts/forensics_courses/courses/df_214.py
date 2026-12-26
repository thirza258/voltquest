"""DF-214 Practical Incident Investigation."""

from ..dsl import artifact, case_note, challenge, course, lesson, q, timeline, tree

COURSE = course(
    "DF-214",
    summary="Lead an incident from the first report to the result: decide what is urgent, find the scope, connect records across systems, compare explanations, know when to stop, and report to managers and technicians.",
    objectives=[
        "Examine a report in a short triage and secure the source that disappears first.",
        "Build the scope in rounds and separate affected, examined and unexamined systems.",
        "Connect the records of several systems with keys and judge the weakest join.",
        "Use a hypothesis matrix to choose the next record, and write a reconstruction with its gaps.",
        "Apply stop conditions and write one result for the management and for technicians.",
    ],
    lessons=[
        lesson(
            "Triage and scope: the first hours",
            [
                "A case often begins with a report from a person or an alarm from a rule, and both can be wrong. Triage is the short examination that separates incidents from false alarms and decides what happens next. Open the original record behind the report first and confirm that the event took place. Then estimate the effect: which business process is touched, which data, and how much time is left before the next damage. NIST SP 800-61 Rev. 3 from April 2025 names the same order, a preliminary review and then an estimate of severity and urgency. It also advises against handling incidents in the order of their arrival. Write down the result with the time, even if the report was a false alarm.",
                "Two deadlines begin with the first minute. One belongs to the damage: a payment run at noon, an open session, a machine that still sends data. The other belongs to the evidence. A log with a fixed size overwrites its oldest entries, a gateway deletes its old records after some weeks, and the memory of a computer is lost at a restart. Look at the oldest entry of each log and calculate when your event will disappear. Secure the source that disappears first, even if another one looks more interesting. Some measures against the damage also destroy evidence, for example a new installation. The incident lead decides about such a conflict. Your part is to say in one sentence what would be lost.",
                "The scope is the list of everything that the incident touched. Build it in rounds. Take a value that you know, such as an account, an address, a session or a file hash, and search it in every source that can contain it. Note the value, the source, the period and the result. A hit gives you new values for the next round, and the search ends when a round brings nothing new. Keep three lists: affected, examined without a hit, and not examined. Without a hit means that this value was not found there. It does not mean that the system is clean. NIST warns that a superficial search underestimates an incident, which can then continue on other systems.",
                "Turn the report into a few questions that can be answered, for example which account changed the records, how it reached the system, and what else it did. DF-108 Digital Investigation Methodology shows how to word them. Note who gave you the task and what you may examine. Keep a work log of the response team as well. Administrators log on to affected servers, change passwords and start programs, and a week later their traces look like traces of the incident. Write down the person, the computer, the account, the action and the time in UTC. This log protects your colleagues, because it explains the traces that they left.",
            ],
            example="""Lipa Parts, wholesaler of bicycle parts in Prague, 11 September 2026, all times UTC

06:50  Report    The payment list shows unknown bank details for supplier 4471. Payments go out at 10:00.
07:05  Real?     Yes. The audit table of buy-app has the change: 10 September 19:41:55, t.vesely.
07:15  Effect    Money is at risk today. The finance manager stops the payments.
07:20  Evidence  The Security log of TS-02 begins on 8 September at 14:00 and holds 65 hours. The logon
                 of 10 September 19:33 will be overwritten on 13 September at about 12:53. Export now.

Round  Value searched                     Source            Result
1      changed bank details, 90 days      buy-app           14 changes, 2 without a request: 4471, 2093
2      account t.vesely, 10 September     Windows servers   logon on TS-02 from the VPN network
3      this VPN address at 19:33          vpn-gw            session of m.dvorak from 203.0.113.58
4      203.0.113.58, 30 days              vpn-gw            a second session on 8 September
5      VPN address of 8 September         Windows servers   logon on FILE-01, a new system
6      session and account on FILE-01     all sources       nothing new, the search ends""",
            pitfall="Do not close an alert with the words nothing suspicious found. Write which value you searched, in which sources and for which period. A search in the logs of one day says nothing about the day before, and a blocked attempt shows that somebody tried.",
            check=q("It is 09:00. The Security log of a server has a fixed size, and its oldest event is from 07:00 on the day before. The logon that interests you was recorded yesterday at 10:00. What do you do first?",
                    "Export the log now, as the logon will be overwritten at about 12:00 today",
                    ["Complete the scope first, as the log covers 26 hours and is safe until tomorrow", "Ask the owner of the account first, as a log file keeps its events for 30 days", "Restart the server first, so that the log is closed and does not change any more"],
                    "The log holds 26 hours. The logon is three hours younger than the oldest event, so at the same rate it will be overwritten in about three hours. The 26 hours describe the whole log and not the time that is left for your event. A restart destroys other evidence, such as the memory.", 1),
            diagram=tree("Scope list after the sixth round", "A tree with the three lists of the scope: affected systems, records and accounts, systems and changes that were examined without a hit, and sources that were not examined, each with its reason.",
                         [("Affected", ["buy-app: suppliers 4471 and 2093", "Servers TS-02 and FILE-01", "Accounts t.vesely and m.dvorak"]),
                          ("Examined without a hit", ["TS-01 and TS-03: logons since 8 September", "buy-app: 12 changes with a request"]),
                          ("Not examined", ["Cloud mail: access is requested", "Device behind 203.0.113.58: not ours"])]),
        ),
        lesson(
            "Correlation: follow a key through the systems",
            [
                "Correlation joins records from different systems that belong to one action. DF-210 connected them through a value that both records contain. This course calls it a key, and every key has an area in which it is valid. A Logon ID is a locally unique identifier, and Microsoft guarantees it for one Windows system until its next restart. The same number on another server means nothing. A process ID is valid until the process ends, and later another process can receive it, so note the start time too. An internal address belongs to a device or a VPN session for the time of its assignment. A file hash is valid everywhere, but it names a content and no user. A timeline tool such as Plaso sorts all records by time. Finding the keys remains your work.",
                "Shared addresses are weak keys. Unless IP virtualisation is configured, all sessions on a Windows terminal server use the address of the server. A proxy and a router with address translation have the same effect. The next system then sees one address for fifty people, and you need the port, a request ID or an account name to separate them. Event 4624 has a field for the source port, while the usual log formats of web servers leave it out. If network traffic was recorded, the port leads you to the connection in Wireshark. On the Internet, providers share public addresses among customers. RFC 6302 therefore recommends that servers record the source port and a UTC time that is accurate to the second. If your log lacks them, the address may lead to a whole group of customers.",
                "Work backwards first. Begin with the damage, for example a changed record, and ask which session made it, from which address this session came, and who held the address at that moment. Write one line for each step with the record, the key to the next record and your judgement of its strength. At the entry point you turn round and go forwards. Search everything that the sessions on this path did from their first to their last second: programs, files, records, connections to other systems. The way back shows you the origin. The way forwards shows you actions that nobody has reported yet.",
                "A chain is as strong as its weakest join, so return to that place and look for a second key. In the example the web session came from the address of a terminal server on which six people worked. The account name agrees. The same account had one session on this server that evening, and a browser was started under its Logon ID two minutes before the login to the application. Each of these points is weak alone, and together they support the join. Be careful with joins by time. First compare the clocks with an event that both systems recorded, such as the connection between them. DF-210 Timeline Reconstruction shows how to measure and correct the difference.",
            ],
            example="""Who changed the bank details of supplier 4471?  10 September 2026, all times UTC

Backwards                                                                                   Join
1  buy-app, audit table    19:41:55  supplier 4471 changed by t.vesely in session w-70b1
      key to 2: session w-70b1, valid in buy-app                                            strong
2  buy-app, sessions       19:38:20  w-70b1 begins, t.vesely, client 10.30.2.25 = TS-02
      key to 3: account name and the address of a server with six users                     weak alone
3  TS-02, event 4624       19:33:41  type 10, t.vesely, from 10.30.8.21, Logon ID 0x5C1A9F2
      key to 4: address 10.30.8.21 at 19:33:41                                              strong
4  vpn-gw, session 88213   19:31:07 to 19:53:11, m.dvorak, from 203.0.113.58, assigned 10.30.8.21

Second key from 2 to 3     TS-02, event 4688, 19:36:12: browser started under Logon ID 0x5C1A9F2

Forwards
session w-70b1             19:44:02, supplier 2093 changed as well
Logon ID 0x5C1A9F2         the usual programs of the desktop, the browser and no other program""",
            pitfall="Do not search for an internal address without its time. Dynamic addresses change their owner, sometimes several times a day. The first hit in the VPN log can belong to a colleague who used the address in the morning.",
            check=q("A server in Prague writes its log in local time, UTC+2. It shows a connection from 10.30.8.21 at 16:40. The VPN log uses UTC: p.novak held this address from 06:12 to 14:55, and m.dvorak from 19:31 to 19:53. Which session fits?",
                    "The session of p.novak, since 16:40 local time is 14:40 UTC",
                    ["Neither session, since 16:40 lies between the two periods", "Neither session, since 16:40 local time is 18:40 UTC", "The session of m.dvorak, since this account is under suspicion"],
                    "Local time is two hours ahead of UTC, so you subtract two hours and get 14:40. At that moment p.novak held the address. Without the conversion, or with a conversion in the wrong direction, no session fits. The suspicion against an account is no key at all.", 2, covers="clocks-matter"),
            diagram=tree("Where a key is valid", "A tree of keys by their area: Logon ID and process ID on one computer, a session number in one application, an internal address in one network, and file hashes and public addresses everywhere with limits.",
                         [("One computer", ["Logon ID, until the restart", "Process ID, until the process ends"]),
                          ("One application", ["Session ID, until logout or expiry"]),
                          ("One network", ["Internal address, during its assignment"]),
                          ("Everywhere", ["File hash, names a content", "Public address, with port and time"])]),
        ),
        lesson(
            "From the matrix to the reconstruction",
            [
                "The chain ends at accounts and addresses. Who acted, and why, needs rival explanations. DF-108 introduced the matrix with hypotheses in columns and evidence in rows. In a running case this matrix is also your work plan. Every cell with a question mark is a possible next step. Write down which record could decide it, how much effort it needs, who has to allow it and when the record will disappear. Begin with a record that separates your two leading hypotheses. If several records can do this, take the one that disappears first. A record that is about to disappear but separates nothing is copied for later. It does not come first in the analysis.",
                "Keep every version of the matrix with its date. On the first day it contains weak signs, and some of them will change. A reader should be able to see which new record changed your judgement. Treat the signs strictly. In the example the laptop of M. Dvorak was off on that evening, which speaks against hypothesis H2. A person can also use another computer, so this minus is weak. The opposite mistake is common too: a plus is taken as proof, although several columns have it. Two account names in one chain look like two people, but one person with two passwords leaves the same records.",
                "The reconstruction puts the result in order. Write numbered steps. Each step has a time in UTC, one statement, a reference to the record, the join to the step before and a class. Use the classes from DF-108: confirmed, supported, inconclusive and contradicted. The subject of the sentence is what the record names, so an account, an address or a program. A gap is a step of its own. The first known session in the example took place on 8 September, and nobody knows yet how the passwords were obtained. The first event that you know is the beginning of your evidence. The incident itself may have begun earlier.",
                "Test the finished reconstruction before you send it. Read it backwards and ask whether each step needs the one before it. Compare it with the scope list, because every affected system has to appear in it. Then ask what should exist if the story is true. A session on a file server should have left a logon event on this server. If a source worked during that time and the trace is missing, the story has a problem, and you look again. Finally let a colleague search for a finding that the story does not explain. DF-316 Advanced Incident Reconstruction continues here with weights, time intervals and dependent sources.",
            ],
            example="""H1  the owner of t.vesely worked late          H2  the owner of m.dvorak used both accounts
H3  another person used both accounts          H4  an import job changed the records

Evidence, version 2, 11 September 2026, 14:00 UTC                 H1    H2    H3    H4
E1  both changes were made in a browser session on TS-02          +     +     +     -
E2  this session came through the VPN account m.dvorak            -     +     +     0
E3  its public address was not seen before 8 September            0     ?     +     0
E4  the laptop of m.dvorak was off from 15:48 to 05:31            0     -     0     0

H1 and H4 have a strong minus, H2 has a weak one, H3 has none. H2 stays in the matrix.

Decides       Next record                             Effort     Allowed by         Disappears
H2 or H3      second factor of VPN session 88213      1 hour     IT manager         10 October
H2 or H3      provider behind 203.0.113.58            weeks      legal office       unknown
first gap     mail log since 1 August                 2 days     data protection    from 30 October""",
            pitfall="Do not write the name of a person where the record names an account. That the account t.vesely was used is a finding. That T. Vesely changed the data is a claim about a human being, and the audit table cannot support it.",
            check=q("Two hypotheses are left: the owner of an account logged in, or another person used the password. Four records are still available. Which one do you examine first?",
                    "The log of the second factor, which names the confirming device and is kept for 7 days",
                    ["The firewall log, which repeats the address from the VPN log and is kept for 3 days", "The audit table, which shows the same account in both cases and is kept for a year", "The list of changed suppliers, which is complete and can be printed within a minute"],
                    "Examine the record that would look different under the two hypotheses, and the confirming device can do this. The firewall log disappears earlier, so copy it now, but it shows the same address in both cases. The other two records describe the damage and not the person.", 3),
            diagram=timeline("Reconstruction, version 2, with its first gap", "A timeline in UTC: an open gap before 8 September, the first known VPN session with a logon on FILE-01, the VPN session and logon of 10 September, the two changed records, and the report on 11 September.",
                             [("Before 8 Sept", "Open: how the passwords were obtained", "warn"), ("8 Sept, 20:14", "First known VPN session from 203.0.113.58, then FILE-01", "data"), ("10 Sept, 19:31", "VPN session of m.dvorak from this address", "data"), ("19:33", "Logon on TS-02 with t.vesely", "data"), ("19:41, 19:44", "Bank details of two suppliers change", "key"), ("11 Sept, 06:50", "Accounting reports the first change", "key")]),
        ),
        lesson(
            "When to stop, and one result for two audiences",
            [
                "An investigation has no natural end, because every log leads to another one. Agree on stop conditions at the beginning and write them into the task. You stop when each question has an answer with a class, or when the available records cannot decide it. You also stop when no remaining test could change a decision, or when the agreed time or budget is used up. Some findings interrupt the work at once: a system that belongs to somebody else, data that you are not allowed to see, or signs of a serious crime. Then change nothing, secure what you already have, and inform the person who leads the case. More authority can be given later. A step without authority cannot be taken back.",
                "Stopping is a step that belongs in your notes. Write which condition was met, which questions are open, which sources were kept and for how long, and which new fact would reopen the case. The response continues after your part. The people who repair the systems need the list of what was not examined as much as the list of findings. If new evidence arrives, publish a new version with a date and name the changes. Do not correct an old version without a trace, since decisions were based on it.",
                "Several readers wait for the result, and they need different things. NIST SP 800-86 says that senior management might want an overview and measures for the future, while a system administrator might want to see the traffic in great detail. The version for the management fits on one page. It says in plain words what happened, what it means for the business, how certain this is, what is unknown, and what has to be decided by when. It contains no event numbers. It does contain the limitations. If they are missing, somebody may tell customers that no data was copied, although nobody has examined this. Laws and contracts can set deadlines for such notifications, so inform the responsible office early.",
                "The version for technicians must allow them to check and to act. It lists each finding with its record, the time in UTC and the query. It names the values that others should search, with the period in which each value was valid. A public address can belong to somebody else next week, and a block without an end date then hits the wrong person. Write both versions from one list of findings and use the same numbers. Remove a sentence that has no finding behind it. A limitation that stands in one version has to stand in the other as well. DF-110 Forensic Documentation & Reporting shows the structure of a full report.",
            ],
            example="""Findings, version 3, 11 September 2026, 15:00 UTC
F-1  The bank details of two suppliers were changed on 10 September without a request.   confirmed
F-2  The changes came from the account t.vesely in a VPN session of m.dvorak.            supported
F-3  The account m.dvorak logged on to FILE-01 on 8 September at 20:16.                  confirmed
F-4  The owners of the two accounts did this themselves.                                 inconclusive
F-5  The payment run of 11 September was stopped, and no money was sent.                 confirmed

For the management
On Thursday evening the bank details of two suppliers were changed without a request (F-1). The
payments were stopped on Friday morning, and no money was sent (F-5). The accounts of two employees
were used, one of them also on the file server two days before (F-2, F-3). We do not know who used
them (F-4) or whether files were copied. The mailboxes have not been examined yet. Please decide
today whether each change of bank details needs a call to the supplier from now on.

For the technicians (F-1 to F-3, shown without the queries)
F-1  buy-app, audit table, 19:41:55 and 19:44:02 UTC. Second origin: both suppliers deny a change.
F-2  vpn-gw, session 88213, 2026-09-10 19:31:07 to 19:53:11 UTC, m.dvorak, 203.0.113.58, 10.30.8.21
     TS-02, Security log, event 4624, 19:33:41 UTC, type 10, t.vesely, from 10.30.8.21
F-3  vpn-gw, session from 2026-09-08 20:14 UTC. FILE-01, event 4624, 20:16 UTC, from its VPN address
     Please search 203.0.113.58 in all logs from 8 to 11 September.
     Not recorded: reading of files on FILE-01. Not examined: cloud mail.""",
            pitfall="Do not make the uncertain part smaller for the management. If the short version says that the intruder was stopped, and the technical version says that two systems were not examined, the decision rests on the wrong sentence.",
            check=q("All questions of a client have an answer. A colleague wants to examine the firewall logs of three more months, which takes four days. No open decision depends on them. What do you do?",
                    "Stop, and name the three months and the reason in the report",
                    ["Examine the months, since a complete case has to use every log", "Examine one month, and report its result for all three months", "Stop, and leave the months out, since the client did not ask"],
                    "A stop condition is met, because no remaining test could change a decision. The reader still has to know which sources were not examined. Silence about the three months would look like a search without a hit, and one month says nothing about the other two.", 4),
        ),
    ],
    artifacts=[
        artifact("Report or alarm with its original record", "Ticket system, alarm list of the SIEM, mail or call from a department", "Who or which rule noticed something, when, and which record caused it.", "Can be a false alarm or a late observation. The time of the report is not the time of the event."),
        artifact("VPN gateway log", "Gateway or authentication server, often forwarded to a SIEM", "Account, public address, assigned internal address, and begin and end of each session.", "Names an account and no person. The assigned address is valid only between begin and end."),
        artifact("Logon and process events of a terminal server", "Security.evtx, events 4624, 4634 and 4688", "Source address, logon type and Logon ID of a session, and the programs started in it.", "Process events need an audit policy. Other systems see one address for all users of the server."),
        artifact("Audit table of an application", "Database of the business application", "Which account changed which record, in which web session, often with the old and the new value.", "Shows what the program was built to record. A database administrator can change the table."),
        artifact("Records of address assignment", "DHCP server, VPN gateway, router with address translation", "Which device or session held an address or a port at a given time.", "Often kept for a short time. Without the exact time and the port the result can be wrong."),
        artifact("Records of the second factor", "Identity provider or authentication server", "Method, device and result of each confirmation, and newly registered devices.", "Shows that a device was used. Who held it, and why the request was confirmed, stays open."),
        artifact("Change requests and duty plans", "Ticket system, calendar, paper folder", "Whether an action was ordered, planned or part of the normal work.", "Often incomplete or written later. A missing request does not prove a bad intention."),
        artifact("Work log of the response team", "Your own notes and those of the administrators", "Which logons, restarts and changes belong to the response and not to the incident.", "Depends on discipline. An action that nobody noted looks like an action of the intruder."),
    ],
    note=case_note(
        "An alert two days before the attack",
        "In March 2024 the British Library published a review of the attack that became visible on 28 October 2023. Forensic analysis found the first evidence of an external presence on its network at 23:29 on 25 October. The monitoring system blocked suspicious activity automatically at 00:21, and the IT security manager was alerted at 01:15. The manager extended the block, started a vulnerability scan, which had no results, and watched the activity log. In the morning the infrastructure team analysed logs in detail and did not identify any obviously malicious activity. The password was reset, and the account was unblocked later that day. On 28 October 440 GB of data left the network at 01:30, and servers were encrypted or destroyed. In hindsight the library and its advisers believe that the first intrusion was reconnaissance. The review also states what stays open: the exact point of entry is not certain, because servers were severely damaged and the attackers had taken measures against a forensic analysis.",
        "Among its lessons the review names an in-depth security review after even the smallest signs of intrusion. When you close an alert, write which values you searched, where and for which period. A later alert can then be connected with it.",
        ("British Library: Learning Lessons from the Cyber-Attack, cyber incident review, 8 March 2024", "https://www.bl.uk/home/british-library-cyber-incident-review-8-march-2024.pdf"),
    ),
    challenge=challenge(
        "Lead the investigation The Unauthorized Account from the report to the result, without the guide. Begin with one page of triage: what is reported, what could be urgent, and which log ends first. Write down your stop conditions before you open the second source. Search in rounds until a round brings nothing new, build the chain from the reported action back to the entry point, and follow the same sessions forwards. Finish with two short versions of the result, one for the management and one for technicians.",
        [
            "The scope has three lists: affected, examined without a hit, and not examined.",
            "Each join in the chain names its key, the area in which the key is valid, and its strength.",
            "At least three hypotheses, one of them innocent, are compared, and the deciding record is named.",
            "The reconstruction separates accounts from people and shows each gap as a step of its own.",
            "Both versions use the same finding numbers and contain the same limitations.",
            "The notes say which stop condition was met and what would reopen the case.",
        ],
    ),
    practice=[
        q("A rule reports that the login of a supplier account was blocked at night. The log of this server shows nothing else for the night, and a colleague wants to close the alert. Which step is missing?",
          "A search for the account and the address on other systems and days",
          ["A vulnerability scan of the server, which shows who tried to log in", "A second alarm, since a single alarm does not count as an incident", "A release of the account, since the rule has stopped the attempt"],
          "The block ended one attempt on one system. The same account or address may have been used elsewhere or on an earlier day, and a search in rounds shows this. A scan finds weaknesses and names no person. The release may follow later, after this search and with a new password.", 1),
        q("Event 4624 on SRV-10 holds the Logon ID 0x3E9A41. Ten minutes later, event 4688 on SRV-20 holds the same Logon ID. What follows for your chain?",
          "Nothing yet, as a Logon ID is valid on one computer until its restart",
          ["The program on SRV-20 was started by the session that began on SRV-10", "The session moved from SRV-10 to SRV-20 within these ten minutes", "The two servers are copies of one virtual machine in the same state"],
          "Each Windows system gives out its own Logon IDs, so the same number on two computers connects nothing. Look on SRV-20 for the event 4624 with this Logon ID. Its account and its source address show where that session came from, and they can lead you back to SRV-10.", 2),
        q("The technical version says: FILE-01 does not record who reads files, so copying could not be examined. Which sentence fits the version for the management?",
          "We cannot say whether files were copied, because the server does not record it",
          ["No files were copied, because we did not find any trace of it on the server", "Files were probably copied, because this is usual in incidents of this kind", "The technicians have further information about the file server FILE-01"],
          "Both versions need the same limitation in words that their readers understand. The sentence that no files were copied turns a missing record into a fact. A general experience with other incidents is no finding of this case, and a reference to the technicians hides the open point.", 4, covers="absence-not-proof"),
    ],
    exam=[
        q("You search for a file hash on 40 servers. Two servers have the file. Six servers were switched off and did not take part in the search. How does your scope list look?",
          "2 affected, 32 without a hit for this hash, 6 not examined",
          ["2 affected, 38 without a hit for this hash, 0 not examined", "2 affected, 32 clean servers, 6 servers without a problem", "8 affected, 32 clean servers, 0 servers not examined"],
          "Nobody has looked at the six servers, so they belong to the third list. The 32 servers do not have this file, but they may hold other traces, and the word clean says too much. To count the six servers as affected would be a guess.", 1, covers="absence-not-proof"),
        q("A service on the Internet reports that the public address 198.51.100.20 of your company attacked it at about 09:14. Behind this address 300 computers share one router. What do you ask the service for?",
          "The source port and the exact time with its zone",
          ["The country and the provider of the public address", "The number of attempts and the name of the target", "The name of the browser that sent the requests"],
          "The router gives each connection a port of the public address. With the port and a time that is accurate to the second, the records of the router can name the internal computer, if it keeps such records. RFC 6302 recommends that servers log both. Many of the 300 computers may use the same browser.", 2),
        q("An account was used at 02:10. The telephone of its owner confirmed the second factor, and the owner says that they were asleep. What do you write in the reconstruction?",
          "The account and the telephone were used, and the person is still open",
          ["The owner logged in, since the telephone confirmed the second factor", "Another person logged in, since the owner was asleep at that time", "The second factor did not work, since the owner denies the login"],
          "The log shows that an account and a device were used. It does not show who held the telephone, or whether the owner confirmed a request without reading it. The statement of the owner is evidence as well, and alone it cannot decide the question. Look at the type of request and at earlier requests.", 3),
        q("The first known session of an unknown person took place on 8 September. The correct password was used. With which step does your reconstruction begin?",
          "With a gap before 8 September, as the source of the password is unknown",
          ["With the session of 8 September, as an incident begins with its first record", "With a false e-mail in August, as passwords are usually stolen in this way", "With the report of 11 September, as the case was opened on this day"],
          "Somebody knew the password before the first session, so something happened earlier that your records do not show. The gap is a step of its own and names the open question. The false e-mail is one possible explanation without a record, and the report is the last event of the story.", 3),
        q("You follow an address to a server of another company. Its administration page is open without a password, and it may hold the logs that you need. What do you do?",
          "Stop here, note what you saw, and inform the person who leads the case",
          ["Read the logs without a change, and name the server in your report", "Copy the logs at once, since the other company could delete them soon", "Close the case, since its trace has left the network of your client"],
          "Your authority ends at the systems of your client. An open page is no permission, and reading the logs would already be access without authority. The person who leads the case can contact the other company or an authority. The case goes on, because other questions are still open.", 4),
    ],
    sources=[
        ("NIST SP 800-61 Rev. 3: Incident Response Recommendations and Considerations for Cybersecurity Risk Management", "https://csrc.nist.gov/pubs/sp/800/61/r3/final"),
        ("NIST SP 800-86: Guide to Integrating Forensic Techniques into Incident Response", "https://csrc.nist.gov/pubs/sp/800/86/final"),
        ("FIRST: CSIRT Services Framework 2.1", "https://www.first.org/standards/frameworks/csirts/csirt_services_framework_v2.1"),
        ("Microsoft: Event 4624, An account was successfully logged on", "https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-10/security/threat-protection/auditing/event-4624"),
        ("Microsoft: Security glossary, locally unique identifier", "https://learn.microsoft.com/en-us/windows/win32/secgloss/l-gly"),
        ("Microsoft: Remote Desktop IP virtualization in Windows Server", "https://learn.microsoft.com/en-us/windows-server/remote/remote-desktop-services/internet-protocol-virtualization"),
        ("RFC 6302: Logging Recommendations for Internet-Facing Servers", "https://www.rfc-editor.org/rfc/rfc6302"),
    ],
)
