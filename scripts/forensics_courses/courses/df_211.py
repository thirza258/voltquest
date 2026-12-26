"""DF-211 Log Forensics & SIEM Investigation."""

from ..dsl import artifact, case_note, challenge, course, flow, layout, lesson, q, timeline

COURSE = course(
    "DF-211",
    summary="Work with logs that left their system: read syslog, forwarded Windows events and JSON, check what a parser changed, calculate how many alarms are false, and find out what a silent hour means.",
    objectives=[
        "Decode syslog messages in both common formats and name what the older one leaves out.",
        "Check how a parser mapped raw events to common fields and to UTC.",
        "Explain which events a threshold rule or a sequence rule cannot see.",
        "Calculate the share of true alarms from the number of events and the false alarm rate.",
        "Measure the coverage of a log collection before you interpret an empty result.",
    ],
    lessons=[
        lesson(
            "Syslog: one name, two formats",
            [
                "Syslog is an old and common way to send messages to a central place. The sender is the originator, a relay passes messages on, and a collector stores them. On the network every message starts with a number in angle brackets, the priority. It combines two values: facility times eight plus severity. The facility names the part of the system, for example 4 and 10 for authentication, 3 for services and 16 to 23 for local use. The severity runs from 0 for an emergency to 7 for debug. So <38> means facility 4 and severity 6, an informational message about authentication. The text files on a server usually lack this number, because the syslog service leaves it out when it writes the line.",
                "RFC 3164 from 2001 describes the older format. It is an informational document about what existing software did, so real devices differ from it in many details. The time, the host name and a tag with the program name follow the priority. The time is the local time of the sender, without a year, a zone or fractions of a second. A day with one digit is written with two spaces after the month, and this small detail breaks simple search patterns. If a relay receives a message without a valid time, it inserts its own local time and the name or address under which it knows the sender.",
                "RFC 5424 from 2009 replaced it with a stricter format. After the priority comes a version number, then a complete time with date, up to six decimal places and the offset from UTC. Host name, application name, process ID, message ID and structured data in square brackets follow. A hyphen stands for an empty field. Two structured elements are useful for you. timeQuality says whether the sender believed that its clock was synchronised, and meta can carry a sequenceId that counts the messages, so that a gap becomes visible. Both are optional. You will meet both formats today, often on the same collector.",
                "The transport decides how complete the collection can be. Classic syslog uses UDP. Nobody confirms a message, so it can disappear without a trace. Messages can arrive in a different order, and the receiver cannot verify who sent them. RFC 5426 states these limits and recommends TLS for general use. TCP repeats lost packets, and TLS builds on it. If the connection breaks, however, the sender cannot always know which messages arrived, as RFC 5425 states. A queue can overflow as well, and a relay can filter. For an important finding, compare the central copy with the log on the device itself. If they differ, the difference is a finding too.",
            ],
            example="""One failed login on ticket-web-01 of Coastline Ferries, as two senders would write it

RFC 3164   <38>Jun  9 04:17:32 ticket-web-01 sshd[30214]: Failed password for invalid user
           admin from 203.0.113.77 port 41822 ssh2

RFC 5424   <38>1 2026-06-09T04:17:32.204911+03:00 ticket-web-01.coastline.example sshd 30214 - -
           Failed password for invalid user admin from 203.0.113.77 port 41822 ssh2

38 = 4 x 8 + 6      facility 4 (authentication), severity 6 (informational)
First line          04:17:32 local time, year and zone unknown
Second line         01:17:32.204911 UTC on 9 June 2026""",
            pitfall="Do not let an import tool guess the missing year and zone without telling you. A file from December that is imported in January can end up in the wrong year, and a collector in another country can shift all lines by hours. Write down what was assumed and test it with one known event.",
            check=q("A label printer sends messages without a valid time. In the central log each of its lines has a time and the printer's IP address as host name. A relay stands in between. What does this time show?",
                    "The moment at which the relay handled the message",
                    ["The moment at which the printer wrote the message", "The moment at which the collector stored the message", "The time zone in which the printer was last configured"],
                    "According to RFC 3164 a relay adds its own local time and the name or address of the sender when the message has no valid time. The event itself is a little older. How much depends on the network and on queues, so look for a second source before you use the seconds.", 1),
            diagram=layout("Parts of an RFC 5424 message", "A strip of the message from the example with its parts: priority and version, the time with 32 characters, the host name with 31, the application name, the process ID, two empty fields and the free text.",
                           [("Priority and version", "<38>1", 5, "meta"), ("Time", "with offset +03:00", 32, "key"), ("Host name", "ticket-web-01.coastline.example", 31, "data"), ("Application", "sshd", 4, "data"), ("Process ID", "30214", 5, "data"), ("Message ID and structured data", "- -, both empty", 3, "free"), ("Message", "free text", 72, "data")]),
        ),
        lesson(
            "Forwarding, JSON and one common schema",
            [
                "Windows has its own method, Windows Event Forwarding. A collector holds subscriptions, and each one contains a query that selects channels and events. The clients send what matches, and it arrives in the log ForwardedEvents or in another log that the subscription names. Forwarding is passive. It cannot switch on auditing or enlarge a log. By default it transfers only events that are written after the subscription reached the client. Normal delivery can wait 15 minutes, the mode with low latency about 30 seconds, and the mode that saves bandwidth up to six hours. The log of the client is the buffer. If it overwrites events that were not yet sent, the collector receives no notice of the gap.",
                "Many applications and cloud services write events as JSON, often one object per line. Names and values are easy to separate, but JSON defines neither the names nor the form of a time. One program writes ts as milliseconds since 1970, another writes a text with an offset. Long numbers are a trap. RFC 8259 warns that common software stores numbers exactly only up to 9,007,199,254,740,991. The last digits of a longer identifier, or of a time in nanoseconds, can change when a platform reads them. If such a number matters, take it from the original line.",
                "A SIEM is a platform for security information and event management. It brings the sources into one schema. Parsing cuts a line into fields, and normalisation gives them common names and forms. Then one search finds the same address in a firewall line and in a Windows event. The Elastic Common Schema is a published example with names such as source.ip, user.name and event.outcome. Every mapping is an interpretation. A Windows logon event holds two accounts, SubjectUserName and TargetUserName, and a parser that takes the wrong one points to the wrong account. A line that fits no pattern may be stored as plain text, where rules on fields do not find it.",
                "A normalised event has more than one time. The schema of Elastic separates the time of the event, the time at which the collecting program first saw it, and the time of arrival in the central store. Normally they follow each other in this order. A long distance points to a delay or a later import. An event that arrived before it happened points to a wrong clock or a wrong zone. The schema also has a field for the complete original text. Use it to check the parser, and quote the original text in your report next to the converted values.",
            ],
            example="""Three failed logins of 9 June 2026 before and after normalisation

Field           Windows, event 4625         Linux, syslog file     Booking app, JSON
Raw time        2026-06-09T01:16:58.114Z    Jun  9 04:17:32        "ts": 1780967871402
Raw account     TargetUserName=m.saarinen   invalid user admin     "login": "M.Saarinen@coastline.example"
Raw source      IpAddress=203.0.113.77      from 203.0.113.77      "client": "203.0.113.77:51820"

Time in UTC     01:16:58.114                01:17:32               01:17:51.402
user.name       m.saarinen                  admin                  m.saarinen
source.ip       203.0.113.77                203.0.113.77           203.0.113.77
event.outcome   failure                     failure                failure

Added by the parser: year and zone of the Linux line, small letters, removal of domain and port.""",
            pitfall="Do not search in the normalised fields alone. If the parser failed for one source, its fields are empty and the search returns nothing, although the raw line contains the address. Repeat an important search as a text search in the original lines.",
            check=q("In a SIEM all failed logins on a web server show the account APP-07$ in the field user.name. APP-07 is the name of the server. What do you check first?",
                    "Which account field of the raw Windows event the parser used",
                    ["Which administrator changed the password of the account APP-07$", "Whether the attackers used the server account for their attempts", "Whether the web server lost its connection to the domain controller"],
                    "Event 4625 has two accounts. The subject reports the failure and is often the computer itself, while the target is the account that failed to log on. A parser that maps the subject gives the same name for all attempts. The raw event shows the real targets.", 2),
            diagram=flow("From a source to a rule", "Five steps of an event: the source writes it, a forwarder reads it, a parser cuts it into fields, the schema gives common names, and a rule or search uses it. Each step can lose or change something.",
                         [("Source", "event time, original text"), ("Forwarder", "first seen, queue or buffer"), ("Parser", "fields, year and zone added"), ("Schema", "common names, UTC"), ("Rule or search", "works on fields and arrival time")]),
        ),
        lesson(
            "Correlation rules and false alarms",
            [
                "A simple rule raises an alarm when one event matches, for example a new service on a server. A correlation rule connects several events. It needs a condition, a key that says which events belong together, and a time window. The open rule language Sigma has names for the usual kinds. event_count counts events, for example ten failed logins of one account in five minutes. value_count counts different values, for example 20 accounts that failed from one address. temporal needs several kinds of events in one window. temporal_ordered needs them in a fixed order, for example many failures and then a success.",
                "Every parameter also decides what a rule cannot see. A threshold of ten per account misses one attempt on each of 300 accounts. A window of five minutes misses an attempt every ten minutes. Some platforms cut the time into fixed blocks, so that twelve events from 10:03 to 10:07 can fall into two blocks and neither reaches ten. A key works only if a value has the same form in all events, and M.Saarinen@coastline.example and m.saarinen are different texts. Events that arrive late are missed when a rule looks at each period once. If an alarm is missing, find out whether the rule could have fired. Count the events by hand or replay a known case.",
                "Most events in a company are harmless, and this has a strong effect. Take a rule that finds all four attack events of a day and is wrong for one in 1,000 harmless events. With 200,000 events a day it raises about 200 false alarms next to the four true ones. About one alarm in 51 is real, although the rule sounds excellent. Stefan Axelsson described this effect for intrusion detection in 1999 as the base-rate fallacy. The false alarm rate matters far more than a slightly better detection. A second condition or a smaller group of hosts can reduce it, and the result changes from one in 51 to one in six when the rule is wrong for one in 10,000.",
                "An alarm is therefore a question and no finding. Open the original events behind it and check the key, the window and the clocks. Then look for the harmless explanation that exists in this company: a vulnerability scanner, a backup account with an old password, a planned test. Write down the result and the reason, even if the alarm was false. Several alarms about one event count once. The event on the host, its copy at the collector and the alarm from that copy have the same origin. If you change a rule, keep the old text and the date, because the alarms of last month came from the old version.",
            ],
            example="""Rule: raise an alarm for a login that looks unusual, one decision for each event

Events that the rule checks per day              200,000
Events that belong to an attack                  4         all four are found
Harmless events                                  199,996

False alarm rate     False alarms per day        True share of all alarms
1 in 1,000           199,996 / 1,000  = 200      4 / (4 + 200) = 2.0 %     one in 51
1 in 10,000          199,996 / 10,000 = 20       4 / (4 + 20)  = 16.7 %    one in 6

Better detection cannot help here, since the rule already finds all four attack events.""",
            pitfall="Do not silence a noisy rule by excluding a whole account or server. A backup account that causes 40 false alarms a day is also attractive to an intruder. Exclude the exact combination of account, host and time that you have understood, and give the exception an end date.",
            check=q("A rule counts ten failed logins per account in five minutes. In one night a single address tried one password on 300 accounts, and the rule stayed silent. Which change fits this pattern?",
                    "Count the number of different accounts per source address",
                    ["Lower the threshold to three failed logins for each account", "Extend the window for each account from five minutes to a day", "Exclude the source address, so that the noise becomes smaller"],
                    "Each account has a single failure, so no threshold per account above one can work, whatever the window is. The pattern is visible from the other side: one address and many accounts. In Sigma this is a value_count rule. Shared addresses of offices are its typical false alarm.", 3),
            diagram=layout("Two hundred and four alarms of one day", "A strip with the alarms of one day in the example: four true alarms at the left and about 200 false alarms, so that one alarm in fifty-one is real.",
                           [("True alarms", "4", 4, "key"), ("False alarms", "about 200", 200, "warn")]),
        ),
        lesson(
            "Integrity, coverage and a silent hour",
            [
                "A log can change in three places: on the system that wrote it, on the way, and in the platform. A person with administrator rights can clear or edit files on the host. An early copy on another system is valuable for this reason, since a later change on the host does not reach it. In the platform, find out who may delete events, change parsers or shorten the retention, and whether these actions are logged. When you export events, save the query, the time range, the number of results and the original lines, and calculate a hash of the file. The hash shows changes to your export after this moment. It says nothing about the time before.",
                "Measure the coverage before you trust a search. Draw a table with one row for each source and one column for each hour, and fill in the number of events. If a busy server has zero events at noon, check the collection first. Compare with numbers from the source itself, such as record numbers in a Windows log, a sequenceId, or the entries in the local journal. Count once by the time of the event and once by the time of arrival, because the difference shows late deliveries. The retention belongs to this table as well. A platform that keeps 90 days cannot show an event from four months ago.",
                "An empty result has several possible causes. The event did not happen. It happened, but the source was not set to record it. It was recorded and then lost in a queue, on the way or by rotation. It is in the platform under another field, host or time. Or your own account is not allowed to see that part of the data. Go through these causes backwards, from your search to the source. A test helps: search for a known event of the same kind in the same period. If the test finds nothing either, your search says nothing about the question.",
                "Write the result so that another examiner can check it. The sentence that no failed login of m.saarinen was found in the platform between 01:00 and 02:00 UTC describes a search. Add the query and the coverage, for example that the messages of booking-db-01 for this hour are missing in the platform and present in its local journal. The sentence that nobody attacked the database is a different claim, and a gap cannot carry it. Missing data is a finding with a cause that you can often name. DF-210 Timeline Reconstruction shows how to mark such gaps in a timeline.",
            ],
            example="""Messages of booking-db-01 on 9 June 2026, number per hour in UTC

Hour                             00-01    01-02    02-03    03-04
Platform, by time of arrival     1,211        0        0    2,405
Platform, by time of the event   1,211        0    1,187    1,218
Local journal on the server      1,211    1,188    1,187    1,218

02:00   The forwarder restarted. Its queue was only in memory, and 1,188 messages were lost.
03:00   The connection came back, and 1,187 messages arrived late together with the new ones.

Result  The platform cannot answer questions about 01:00 to 02:00. The journal can.""",
            pitfall="Do not accept the status connected of a forwarder as proof of coverage. A sender can be connected and still deliver a part of its events, for example after a change to its filter. Count the events by source and by kind, and compare them with a normal week.",
            check=q("Counted by time of arrival, a file server has no events from 08:00 to 10:00 and three times the normal number from 10:00 to 11:00. Counted by event time, all three hours look normal. What happened?",
                    "The events were delayed and arrived completely after 10:00",
                    ["The server was switched off from 08:00 until 10:00 that day", "An intruder deleted two hours of events and wrote new ones", "The clock of the server was two hours slow until 10:00"],
                    "The event times show normal activity in every hour, and only the arrival has a gap. This fits a blocked connection with a queue that kept everything. An alarm rule that works by arrival time saw the first events two hours late, and this belongs in the report.", 4),
            diagram=timeline("One gap that heals and one that stays", "A timeline of booking-db-01 in UTC: at 01:00 the connection breaks, at 02:00 the forwarder restarts and loses its queue, at 03:00 the connection returns and late messages arrive.",
                             [("01:00", "connection breaks, messages wait in memory", "warn"), ("02:00", "forwarder restarts, 1,188 messages are lost", "warn"), ("03:00", "connection returns, 1,187 late messages arrive", "data"), ("04:00", "normal delivery, the hour from 01:00 stays empty", "key")]),
        ),
    ],
    artifacts=[
        artifact("Syslog message", "Network traffic or the memory of a relay, UDP port 514 or TLS", "Priority, time, host name, program and text as the sender wrote them.", "The older format has no year and no zone. With UDP, losses and false senders stay unnoticed."),
        artifact("Forwarded Windows events", "Log ForwardedEvents on the collector, or a log named by the subscription", "Events of many computers, each with the name of the computer that wrote it.", "Contains what the subscription selected. A client that overwrote events sends no notice."),
        artifact("JSON application log", "Files or streams of applications and cloud services, often one object per line", "Named values, often with request and session identifiers.", "Names and time formats differ between programs. Long numbers can be rounded by the reader."),
        artifact("Normalised event", "Index or table of the SIEM", "Common field names, UTC and one search over all sources.", "Shows the work of a parser. Check it with the original text in the same record."),
        artifact("Alarm of a rule", "Alarm list of the SIEM, with the version of the rule", "That a condition was fulfilled in a time window, and by which events.", "Is no proof of an attack. Its value depends on the false alarm rate and on the coverage."),
        artifact("Forwarder log and queue", "Log files and queue folder of the agent or syslog service", "Restarts, lost connections, full queues and dropped messages.", "A queue in memory is empty after a restart. Losses on the network do not appear here."),
        artifact("Audit log of the platform", "Administration log of the SIEM", "Changes to rules, parsers, retention and access rights, and exports.", "Has to be switched on. An administrator of the platform may be able to change it."),
    ],
    note=case_note(
        "A software change and weeks of incomplete logs",
        "This note rests on press reports. According to them, Microsoft told customers in 2024 that log data of several cloud services was partly incomplete. BleepingComputer quoted a preliminary review by Microsoft in October 2024: a change to the logging service triggered an error in an internal monitoring agent. Affected agents could no longer send their data, but they continued to collect it and to write it into a local cache. A restart ended the blockage, and the agent then sent what was still in its cache. If the cache had been full before, the agent had overwritten its oldest entries, and this data could not be recovered. The gaps began on 2 September and lasted until 19 September, for some services until 3 October. Sign-in logs were among the affected data, and gaps were possible in the security platform that used them. Alarms that depended on this data may not have been raised.",
        "A quiet log can have a technical cause that nobody at the customer sees. Check whether the collection itself worked in the period of your case, and ask the provider about known gaps.",
        ("BleepingComputer: Microsoft warns it lost some customer's security logs for a month (2024, archived copy)", "https://web.archive.org/web/20241111035742/https://www.bleepingcomputer.com/news/security/microsoft-warns-it-lost-some-customers-security-logs-for-a-month/"),
    ),
    challenge=challenge(
        "Work on the challenge case of this course as if you had only its log files and no access to the computer. Begin with a coverage table for all files. Bring the lines into one table with UTC, the original text and the fields that you added yourself. Then write one threshold rule or one sequence rule in plain words, apply it to the table and count what it finds.",
        ["The coverage table shows the first and last entry of each log and every gap that you noticed.", "Each normalised row keeps its original line, and assumed years or zones are marked.", "The rule names its condition, its key and its time window.", "True and false hits of the rule are counted, and each decision has a reason.", "The report separates no record was found from it did not happen."],
    ),
    practice=[
        q("A rule needs ten failed logins of one account in five minutes. Between 10:03 and 10:07 an account has twelve failures, and all of them are in the SIEM. No alarm was raised. What is a likely reason?",
          "The platform counts in fixed blocks, and the failures fell into two of them",
          ["The rule ignores failed logins that happen during normal office hours", "The account was locked, and failures of locked accounts are not recorded", "The failures were too slow, since twelve events need more than five minutes"],
          "With blocks from 10:00 to 10:05 and from 10:05 to 10:10 the twelve events are divided, for example five and seven. A sliding window would have found them. Read how your platform translates a rule, and test it with events that cross a border between two blocks.", 3),
        q("A shop system writes order numbers with 19 digits as JSON numbers. In the SIEM two different orders have the same number, and both end in 120. What do you suspect?",
          "The platform rounded the long numbers when it read them",
          ["The shop system gave the same number to two orders", "Somebody changed the order numbers in the platform", "The two orders are one order that was sent two times"],
          "Many programs store JSON numbers as floating point, which is exact only up to 9,007,199,254,740,991. Longer numbers lose their last digits, and different values become equal. The original lines show the real numbers. Identifiers of this size should be sent as text.", 2),
        q("A Windows Event Forwarding subscription was set up on 3 June with default settings. You look for an event on a client from 1 June and find nothing in ForwardedEvents. What follows?",
          "The collector was not expected to have it, so check the client itself",
          ["The event did not take place, as the collector holds all events", "The client deleted the event before 3 June to hide an action", "The event will arrive within six hours after the next heartbeat"],
          "By default a subscription transfers events that are written after it reached the client. Older events stay on the client, if its log still holds them. The empty result is a property of the collection. A setting exists that also reads existing events, so note how the subscription was configured.", 4),
    ],
    exam=[
        q("A firewall in Lisbon (UTC+1) writes Jun 9 02:17:40 for a connection. A server in Helsinki (UTC+3) writes Jun 9 04:17:32 for a failed login. Both clocks were correct, and both lines use local time. Which event was first?",
          "The failed login on the server, by 8 seconds",
          ["The connection at the firewall, by almost two hours", "The failed login on the server, by almost two hours", "The connection at the firewall, by 8 seconds"],
          "In UTC the firewall line is 01:17:40 and the server line is 01:17:32. The raw texts suggest a distance of two hours, which is the difference between the zones. The older syslog format does not state the zone, so you have to learn it from the configuration of each device.", 1, covers="clocks-matter"),
        q("In a SIEM the arrival time of an event is 40 minutes earlier than its event time. What does this suggest?",
          "The clock or the assumed zone of the source is wrong",
          ["The event was delayed for 40 minutes in a queue", "The event was predicted by a rule of the platform", "The event was written into the platform two times"],
          "An event cannot arrive before it happens. Either the source clock runs ahead or the parser assumed a wrong offset. A queue has the opposite effect, because then the arrival is later than the event. Check other events of the same source to see whether the difference is constant.", 2),
        q("A rule checks 100,000 harmless events a day and is wrong for one in 1,000 of them. On average two attack events occur per day, and the rule finds both. An alarm appears. How likely is it that this alarm is real?",
          "About 2 percent, 2 out of 102 alarms",
          ["About 50 percent, true or false alarm", "About 99.9 percent, 999 out of 1,000", "About 98 percent, 100 out of 102"],
          "The rule raises 100 false and two true alarms a day, so 2 of 102 are real. The value 99.9 percent describes how harmless events are treated, not how reliable an alarm is. This confusion is the base-rate fallacy. The alarm still deserves a check of its original events.", 3),
        q("You search the SIEM for logins to a database server between 01:00 and 02:00 UTC and find none. The coverage table shows no messages of any kind from this server for that hour. What do you write?",
          "No login was found, and the platform holds no data of this server for the hour",
          ["No login took place in this hour, as the search in the platform has shown", "The server was switched off in this hour, as the missing messages show", "An intruder deleted the messages of this hour in order to hide the login"],
          "A search can only speak about data that was collected. If all messages of the server are missing, the empty result has no weight for the question. Shutdown and deletion are possible explanations, and a broken forwarder is another one. Look at the server's own log and at the forwarder.", 4, covers="absence-not-proof"),
        q("A person under suspicion had administrator rights in the SIEM. You have to find out whether events were removed there. Which comparison helps most?",
          "The platform's records against the logs on the sending systems",
          ["The hash of your export today against its hash from tomorrow", "The number of alarms this week against the number last week", "The normalised fields against the original text in each record"],
          "Events that exist on the host and are missing in the platform show a loss there, and its audit log may show the cause. The hash protects your export from now on and cannot show earlier changes. Alarm numbers vary for many reasons, and the parser check needs records that still exist.", 4),
    ],
    sources=[
        ("RFC 5424: The Syslog Protocol", "https://www.rfc-editor.org/rfc/rfc5424"),
        ("RFC 3164: The BSD syslog Protocol (informational, obsolete)", "https://www.rfc-editor.org/rfc/rfc3164"),
        ("RFC 5426: Transmission of Syslog Messages over UDP", "https://www.rfc-editor.org/rfc/rfc5426"),
        ("Microsoft: Use Windows Event Forwarding to help with intrusion detection", "https://learn.microsoft.com/en-us/windows/security/operating-system-security/device-management/use-windows-event-forwarding-to-assist-in-intrusion-detection"),
        ("Elastic Common Schema: event fields", "https://www.elastic.co/docs/reference/ecs/ecs-event"),
        ("Sigma documentation: correlations", "https://sigmahq.io/docs/meta/correlations.html"),
        ("Axelsson: The Base-Rate Fallacy and its Implications for the Difficulty of Intrusion Detection (1999, archived copy)", "https://web.archive.org/web/20060108203605/http://www.raid-symposium.org/raid99/PAPERS/Axelsson.pdf"),
    ],
)
