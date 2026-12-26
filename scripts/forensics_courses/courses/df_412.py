"""DF-412 Digital Forensic Research Capstone."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q

COURSE = course(
    "DF-412",
    summary="Plan and lead an independent multi-source investigation: questions, scope, preservation, one event model, tested tools, alternative explanations, a report and its defence. Then turn one open point into research that others can repeat.",
    objectives=[
        "Write questions and a scope that the evidence can answer, and log every later decision.",
        "Rank sources by the days that remain before their data is lost.",
        "Bring multiple sources into one event model with intervals, clocks and dated identities.",
        "Validate your tools and your reconstruction against known data, and report what is missing.",
        "Defend a report in a review, and plan a study with data, ethics and licences in order.",
    ],
    lessons=[
        lesson(
            "Questions, scope and a preservation plan",
            [
                "This course introduces no new artifact. You plan and lead an independent investigation with several sources, from the first question to the defence of the result. Begin with questions that data can answer. \"What happened to our shop?\" is too wide. \"Which accounts changed prices in the database between 26 February and 12 March 2026?\" can be answered, or the data can show that it cannot be answered. Write for each question which sources could answer it, and which result would count as yes, as no and as undecided. Some questions of a client ask for more than data can give, for example why somebody did it. List them at the beginning and say so. A question that is dropped in silence comes back at the end.",
                "Then set the scope. List the systems, the period with its time zone, the accounts and people whose data you will touch, the permitted actions, and the person who may extend the scope. A multi-source investigation crosses borders between owners. The laptop belongs to the company, the cloud log to a provider, the phone to an employee. Each of them needs its own permission and contact. Write down what you leave out and why. The scope will move during the work. That is normal, as long as each change is a decision with a date, a reason and a name. Keep these decisions in a log. Months later it shows whether a source was unknown, refused or forgotten.",
                "Sources disappear at different speeds. Memory is lost with the next restart, and a log entry is lost when its retention period ends. So sort the collection by the days that remain, even if another source looks more important. For each source, take the oldest event that matters, add the retention period and compare the result with today. In the example the gateway log comes before the cloud log, although the cloud log will probably say more. Ask the owner two questions: does the period count from the event or from the rotation of the file, and can you stop the deletion? Plan for failure too. If a collection does not succeed, record the attempt, the error and the loss, because the report has to explain the gap.",
                "Fix the analysis before you see the data. Write down the propositions, the traces that each one predicts, the tools with their versions, and the point at which you stop. You may change the plan later, and every change goes into the decision log. This keeps two kinds of results apart. A prediction that was written first and then comes true is a test. A pattern that you noticed while reading is an idea, and it still needs a test with other data. Both belong in the report, in different words. NIST SP 800-86 divides the work into collection, examination, analysis and reporting, and devotes a chapter to data from multiple sources. Your plan decides what each phase has to deliver to the next one.",
            ],
            example="Fictional case: changed prices in the ticket shop of a museum. First known event 26 February 2026.\n"
                    "Plan written on 12 March 2026, 09:00 UTC.\n\n"
                    "Source                  Kept for                 First loss           Days left   Order\n"
                    "memory of web-01        until the next restart   restart is tonight       0         1\n"
                    "VPN gateway log         14 days                  12 March                 0         2\n"
                    "disk of laptop EX-01    no limit, but in use     with every use           0         3\n"
                    "proxy log               30 days                  28 March                16         4\n"
                    "database backups        35 days                  2 April                 21         5\n"
                    "cloud audit log         90 days                  27 May                  76         6\n\n"
                    "Decision D-01   12 March, 09:20 UTC: restart of web-01 postponed. Agreed with the head of IT.\n"
                    "Decision D-02   12 March, 09:35 UTC: phones left out. No permission, and no question needs them yet.",
            pitfall="Do not begin with the source that you know best. While you analyse a disk that will still be there next month, the log that expires tonight is gone.",
            check=q("The first event was 13 days ago. The gateway keeps its log for 14 days, the cloud service for 90 days. The cloud log promises more detail. What do you secure first?",
                    "The gateway log, because its oldest entries disappear tomorrow",
                    ["The cloud log, because it will probably answer the main question", "Both of them, as soon as the complete analysis plan is approved", "The source with the smaller export, because it is finished sooner"],
                    "The order follows the days that remain: one day for the gateway, 77 days for the cloud. Importance decides how long you study a source, and not when you collect it. Waiting for an approved plan would cost the first entries.", 1),
            diagram=flow("The way through the capstone", "The steps in order, from questions and scope through preservation, integrity, normalisation, analysis, reconstruction, validation and alternative explanations to a report that is defended in a review.",
                         [("Questions, scope", "What counts as yes, no, undecided"), ("Preservation", "Order by days left"), ("Integrity", "Hashes and custody"), ("Normalisation", "One event model, raw values kept"), ("Analysis", "Tested tools"), ("Reconstruction", "Recorded and inferred apart"), ("Validation", "Known data and known points"), ("Alternatives", "What else predicts this?"), ("Report, defence", "Reply to every comment")]),
        ),
        lesson(
            "One event model and tools that you tested",
            [
                "Bring all sources into one event model, so that you can sort and compare them. DF-210 covers the conversion of times, and DF-313 covers clocks that disagree. Here you decide what a record must keep. Keep the original time exactly as it was written, with its zone or the note that the zone is missing. Store the converted time as an interval from earliest to latest, and name the clock. Keep the actor as the source names it, the action, the object, and the locator that leads back to the bytes. Mark whether the event was recorded or inferred, as in DF-316. If two sources report the same action, keep two records and link them. A merged record looks tidy, but nobody can see any more that the two clocks differed by nine seconds.",
                "One device or person has many names: a login, a number in the cloud, an address, a host name. A mapping table connects them, and each line needs a source and a period of validity. A DHCP server lends an address to a device for a limited time, the lease. In the example, its log shows that 10.20.4.17 belonged to laptop LT-031 until 09:40 UTC and to LT-044 from 09:52 UTC. The database wrote 10:05:31 without a zone. Read as UTC, the event points to LT-044. The server was set to UTC+1, so the event took place at 09:05:31 UTC and points to LT-031. No tool reports such a mistake. Shared accounts need the same care, because one login stands for several people. Count how many events depend on each line, and check the lines that carry the most.",
                "Use your own tools where ready ones do not fit, and test them as in DF-410. Keep two collections of known data. With the first you develop the parser. With the second, which you do not open before, you measure it. A parser that was adjusted until it read one file correctly has shown that it reads this file. Check critical results with a second tool or by hand. Then let the numbers balance at every stage. If 48,210 rows were read, 47,995 parsed and 215 rejected, the sum is right, but the work is not finished. Look at the 215 rows. If they are spread over the whole period, the effect may be small. If they all come from one hour, your timeline has a hole in that hour.",
                "Validation asks whether the reconstruction is true. In an exercise, the author may have kept a log of all actions, the ground truth. Compare with it once, at the end. If you look earlier, you fit your result to the solution. Sort the differences: events that you missed, events that you reported wrongly, and events that you found although the log does not mention them. The third group is not always your mistake, because authors forget automatic actions. In a real case there is no such log. Use known points instead: your own login during the collection, a test message with a known time, a dated paper form. If the reconstruction gets these points wrong, do not trust it for the unknown ones.",
            ],
            example="Event record\n"
                    "  id       E-0412                            source   EX-07, audit table, row 20118\n"
                    "  raw      2026-02-27 10:05:31, no zone      note     server setting UTC+1 (EX-08)\n"
                    "  from     2026-02-27 09:05:30 UTC           to       2026-02-27 09:05:32 UTC, clock db-01\n"
                    "  actor    shop_rw from 10.20.4.17           action   UPDATE prices, recorded\n\n"
                    "Address      Device   Valid on 27 February (UTC)   Source\n"
                    "10.20.4.17   LT-031   06:58:10 to 09:40:02        DHCP log EX-05, lines 88 and 131\n"
                    "10.20.4.17   LT-044   from 09:52:47               DHCP log EX-05, line 140\n"
                    "Result       LT-031. Without the zone it would have been LT-044.\n\n"
                    "Balance      48,210 rows read = 47,995 parsed + 215 rejected\n"
                    "             of the 215: 211 between 02:00 and 03:00 UTC on 1 March, second format after an update",
            pitfall="Do not use a mapping without dates. \"10.20.4.17 is the laptop of the box office\" was true on one morning. Applied to the whole period, it assigns the actions of two devices to one of them.",
            check=q("You adjusted your parser until it read a sample file without an error. The sample comes from the same program as the evidence. What do you do before you use the parser in the case?",
                    "You test it with known files that you did not use before",
                    ["You run it on the sample again and compare the hashes of the output", "You use it, because sample and evidence come from the same program", "You ask a colleague to read the source code and approve the style"],
                    "The parser was fitted to this sample, so the sample cannot show how it deals with other files. A second run shows that the output can be repeated and not that it is correct. A code review is useful, but it does not replace a test with known results.", 2),
        ),
        lesson(
            "Claims, alternatives, report and defence",
            [
                "Write the conclusions as a table before you write the report. Each row is one claim with its class, the evidence for it, the evidence against it, the alternatives that you tested and the observation that would change it. Check the independence of the evidence, as in DF-316: three entries that one collector stamped are one source for the time. The table has a practical effect. A sentence in the report without a row in the table has no support, so find its evidence or delete it. The table also shows where the investigation is thin. If four claims rest on the same export, one error in this export takes all four with it. Then a second source for that export is worth more than a fifth claim.",
                "Test at least one innocent explanation for each central claim, and one with another actor. Write what each explanation predicts, and look for a source in which the predictions differ. If there is none, the claim is inconclusive, however good the story sounds. Treat missing records with the same care. The statement \"no customer data was read on 28 February\" needs three conditions. The log existed on that day, it covered this kind of action, and no entries were lost or rejected. In the example, the audit of read access was not active before 2 March. For the days before, the empty result says nothing. A missing record is an observation about the log. It says something about the event only after you have shown the coverage.",
                "The report has several readers. The first page answers the questions in the order in which they were asked, each with its class and its main limit. The next part gives the findings for each question, and then follows the method. The appendices hold the event file, the mapping table, the decision log and the manifests with the tool versions. Let one person check nothing but numbers: a count on the first page must match the table and the event file. Then build a package with which somebody else can repeat the work. With the same evidence, versions and parameters, that person should get an event file with the same hash. If the hash differs, find the reason before the report leaves.",
                "Then defend the work in a review. The reviewers receive the report and the package and send numbered comments. Give each comment one of three replies. Accepted: you changed the text, and you say where. Clarified: the finding was right, but the text could be misunderstood, so you rewrote it. Rejected: you keep your position and show the evidence for it. Do not reject a comment because the reviewer knows the case less well. The readers of your report will not know it better. Prepare for three questions that fit every investigation. What if this source was changed? What did you not examine? Which result would have shown that you are wrong? If you have no reply to the last one, the claim was never tested.",
            ],
            example="Claim 3     Nobody read the table customers on 28 February.\n"
                    "Class       draft: confirmed      final: inconclusive\n"
                    "For         no entry about read access in the audit log of db-01 (EX-07)\n"
                    "Coverage    audit of read access switched on 2 March, 08:15 UTC (configuration history, EX-09)\n"
                    "Would change   a complete network record of 28 February, or query statistics of the database\n\n"
                    "Comment of the reviewer                              Reply\n"
                    "R1  Claim 3 is stronger than its evidence.           accepted, class changed on pages 1 and 14\n"
                    "R2  Which time zone does figure 2 use?               clarified, UTC added to the axis\n"
                    "R3  The hash of EX-07 shows who exported the file.   rejected, a hash identifies content only (page 6)",
            pitfall="Do not write the first page last and from memory. This is where a careful \"supported\" turns into \"proved\", and it is the only page that many readers open.",
            check=q("A reviewer writes that a nightly import job could also have changed the prices. You did not test this. What do you do?",
                    "You test it, and lower the class of the claim if it stays possible",
                    ["You reject the comment, because the reviewer has not seen the evidence", "You add the comment to the appendix and leave the claim as it is", "You delete the claim, so that nobody can criticise it any more"],
                    "The comment names an alternative with its own predictions, for example the time of the job and its account. Until it is tested, the claim is weaker than the draft says. Hiding the comment or the claim takes away what the reader needs.", 3),
        ),
        lesson(
            "From a case to publishable research",
            [
                "A case asks what happened here. Research asks what holds in general. Look for a point in your capstone where you needed a fact that nobody had published, for example which background actions change a certain field. Turn it into a statement that can fail: synchronisation changes this field in version 5.2, and a preview does not. Search the literature first, because somebody may have measured it already. Then plan the study with conditions, controls, a number of runs and a random order. DF-409 explains such experiments. List the threats to validity, which are the reasons why your result may not hold elsewhere: one version, one language setting, empty test accounts, your own expectation. Reviewers will find them anyway. If you name them first, you can also say what they mean.",
                "Research needs data that others may use, and the case note shows what happens without it. Published collections exist. The M57-Patents scenario, for example, follows a small fictional company from 13 November to 12 December 2009. It contains the network traffic and images of the disks and the memory of the computers. If you create your own data, plan to publish it. An analysis of 715 research articles from 2010 to 2015 looked at the data sets in them. Existing sets made up 54.4 percent, and the rest had been newly created. Of the new ones, only 3.8 percent were released. Use one part of the data for development and another part for the final measurement, and say in the paper which files belonged to which part.",
                "Data about people needs protection, even if no person is the subject of your study. A used disk, a server log or the image of a phone also contains messages of others who never agreed to anything. The Menlo Report of 2012 names four principles for research on information and communication technology: respect for persons, beneficence (avoid harm and increase benefit), justice, and respect for law and public interest. In practice, never take evidence from a case without permission, and ask an ethics board before you collect. Store as little as possible, and remove personal data before a release. If your study finds an error in a tool, inform its maintainers before you publish. Describe how an examiner can recognise the effect, and leave out what would only help somebody to cause it.",
                "Give everything that you publish a licence, so that others know what they may do with it. For data and text, CC BY 4.0 (users must name the author) and CC0 (no conditions) are common. Creative Commons does not recommend its licences for software, so choose a software licence for your scripts. Files of other owners keep their own terms. Digital Corpora, for example, puts its own material under CC0 and points out that this does not cover copyrighted software inside the disk images. Publish the data, the scripts, the versions and the exact steps. An archive such as Zenodo gives each version of a record its own persistent identifier, so a reader can cite the files that you really used. Say what others can check: your calculation with your files, or the effect with their own.",
            ],
            example="From one observation to a study (fictional app)\n\n"
                    "Observation    In the case, the field last_opened changed although nobody opened the file.\n"
                    "Question       Which background actions change last_opened in versions 5.0, 5.1 and 5.2?\n"
                    "Prediction     Synchronisation changes it. A preview and a backup do not.\n"
                    "Conditions     5 actions x 3 versions x 10 runs = 150 runs, in random order\n"
                    "Controls       among the 5 actions: opening by hand (should change), 24 hours without use (should not)\n"
                    "Threats        one operating system, one language, empty accounts, runs on one computer\n"
                    "Release        test files and results CC BY 4.0, scripts MIT, recipe for the image instead of the image\n"
                    "Ethics         invented accounts only, no case data, maintainers informed before publication",
            pitfall="Do not collect first and ask about rights and privacy later. Permission that is missing at the start can rarely be added when the paper is ready, and then nobody can use the data.",
            check=q("Your study used texts that you wrote, your own scripts and an image with a commercial operating system. What can you publish?",
                    "Texts and scripts, each with a licence, and a recipe for the image",
                    ["All of it under CC BY 4.0, because you built the collection yourself", "All of it without a licence, because research is free for everybody", "Only the hash values of the texts, the scripts and the image"],
                    "You can license what you created, and a software licence suits the scripts better than CC BY. The operating system belongs to somebody else, so the image cannot be passed on without permission. A recipe with versions lets others build the same environment.", 4),
        ),
    ],
    artifacts=[
        artifact("Decision log", "Case file, one dated line for each decision", "When and why the scope, a method or a priority changed, and who agreed.", "It contains only the decisions that somebody recognised as decisions."),
        artifact("Overview of retention periods", "Preservation plan, checked with the owner of each source", "Which data disappears first, and the last day for each collection.", "Settings may differ from the documentation. A full disk can delete entries earlier than planned."),
        artifact("Event file", "Common format for all sources, with manifest", "All parsed events with raw time, interval, clock, actor and locator.", "Rejected rows and sources that were never collected are not in it."),
        artifact("Mapping of identities", "Table with period of validity and source", "Which account, address or device name belonged to which device or person at a given time.", "One wrong or undated line moves many events to the wrong device."),
        artifact("Claim table", "Between analysis and report", "Class, support, contrary evidence and alternatives for each conclusion.", "It shows the alternatives that you thought of. A review can add others."),
        artifact("Ground truth log", "Written by the author of a test scenario", "What was really done, and when, for comparison at the end.", "It exists for exercises and experiments only, and automatic actions are often missing."),
        artifact("Data statement", "Beside a published data set", "Origin, content, licence, removed personal data and known gaps of the data.", "It describes what the authors know. It gives no rights to files that belong to others."),
    ],
    note=case_note(
        "A dozen papers and no comparison",
        "At DFRWS 2009, a research conference on digital forensics, Garfinkel, Farrell, Roussev and Dinolt described why much research in digital forensics could not be reproduced. One of their examples was file identification, the task of recognising the type of a file from its header, its footer or a fragment. Slightly more than a dozen papers had dealt with it. One reported an accuracy of 72 percent for JPEG files, as an improvement over 43.83 percent in an earlier paper. Another reported 97.90 percent true positives, and a third gave rates from 83 to 99 percent. According to the authors, none of these results could be compared, because the groups had used different data sets. The sets were not public, so nobody could tell whether a new implementation of an algorithm was correct. The authors released a corpus of one million documents from web servers in the .gov domain. It includes ten subsets of 1,000 files, and they encouraged students to use one for development and another for testing.",
        "An accuracy without a public data set is a number that nobody can check. Plan the release of your data before you collect it, while questions of privacy and copyright can still be solved.",
        ("Garfinkel and others: Bringing science to digital forensics with standardized forensic corpora (2009)", "https://simson.net/clips/academic/2009.DFRWS.Corpora.pdf"),
    ),
    challenge=challenge(
        "Work on the investigation Multi-Environment Digital Investigation without the guide. Write the questions, the scope and the analysis plan before you open the first source. Keep a decision log from the first minute. At the end, let another person review the report, or review it yourself after a break of at least one day, and reply to every comment in writing.",
        [
            "Every question has an answer with a class, or a reason why the evidence cannot answer it.",
            "All sources are in one event file with raw times, intervals, clocks and locators, and the numbers balance at every stage.",
            "At least one own tool was used, and its test with known data is documented.",
            "Each central claim lists the alternatives that were tested and the observation that would change it.",
            "Gaps in the sources are shown with their periods, and no claim rests on a missing record alone.",
            "Every comment of the review has a reply: accepted, clarified or rejected with evidence.",
        ],
    ),
    practice=[
        q("Which of these questions suits an investigation of the shop database best?",
          "Which accounts changed the table prices from 26 to 28 February?",
          ["Which person is responsible for the financial loss of the museum?", "Why did somebody want to change the prices of the exhibition?", "What went wrong in the online business of the museum in winter?"],
          "Accounts, a table and a period can be checked in the data. Responsibility and motives need other evidence and other people. A question about everything that went wrong has no result that would count as yes or no.", 1),
        q("The first page of the report speaks of 312 changed prices, but the event file contains 309. The report is due in one hour. What do you do?",
          "Find the reason for the difference before the report leaves",
          ["Write \"about 310\", because the difference is so small", "Use 312, because a higher number is on the safe side", "Use 309 on the first page and say nothing about the difference"],
          "Three missing or double events can be harmless, or they can be the sign of a parsing error that affects other claims. Readers will find the difference and doubt the rest. If the hour is not enough, report the delay.", 3),
        q("In 10 runs for each condition, synchronisation always changed the field in version 5.2 of an app. Which sentence belongs in the abstract?",
          "In version 5.2 and with our settings, synchronisation changed the field in all runs",
          ["Synchronisation changes the field in this app, as our controlled experiment has now proved", "The field should not be used in investigations, because it is generally unreliable", "The probability that synchronisation changes the field is one, in every version of the app"],
          "The result belongs to one version and one environment. Ten equal runs show a repeatable behaviour under these conditions. The other sentences extend it to all versions or to all uses of the field, which nobody tested.", 4),
    ],
    exam=[
        q("Two weeks into the work, a log points to a server that is not in the scope. You want to examine it. What makes this step defensible?",
          "A dated decision with the reason and the permission of the owner",
          ["The result, provided that the server turns out to be important", "A sentence in the report that the scope was kept flexible", "The use of the same hash algorithm as for the other servers"],
          "The scope may grow, but by a recorded decision and with authority. A good result does not repair a missing permission, and a general sentence does not explain who decided what and when.", 1),
        q("A DHCP log assigns 10.20.4.17 to device A until 09:40 and to device B from 09:52. An event from this address is dated 09:46, and all clocks agree. Which device was it?",
          "It stays open, because no lease covers the moment of the event",
          ["Device A, because it was the last one that had the address", "Device B, because it received the address only six minutes later", "Both devices, because they shared the address for twelve minutes"],
          "The mapping covers neither device at 09:46. Device A may have kept using the address, a third device may have set it by hand, or a log entry may be missing. Record the gap and look for another source, for example the hardware address in the switch log.", 2),
        q("Your parser rejected 215 of 48,210 rows. A colleague says that 0.4 percent does not matter. What do you do first?",
          "Look at the rejected rows and at the period they come from",
          ["Accept it, because every parser rejects a small share of the rows", "Set the rows to default values, so that all of them are counted", "Remove the number from the report before the reviewers can see it"],
          "The share says nothing about the position. If the rows come from one hour, the timeline has no data for exactly this hour, and an important event may be there. Default values would invent data, and hiding the number removes a limit that the reader must know.", 2),
        q("Your report claims that nobody read the table customers on 28 February, because the audit log has no such entry. Which fact decides whether the claim can stand?",
          "Whether the audit recorded read access to this table on that day",
          ["Whether a second tool also finds no entry in the same log file", "Whether the hash of the log file matches the custody record", "Whether the database had many other users on the same day"],
          "An empty result has a meaning only if the log would have shown the action. A second tool repeats the same empty result, and a correct hash shows that the file was not changed after collection. Neither shows what the log covered.", 3, covers="absence-not-proof"),
        q("You would like to use disk images from closed cases for a paper about deleted photos. What comes first?",
          "Permission and an ethics review, or a search for data that may be used",
          ["The removal of all file names, because the images are anonymous after that", "The publication of the images, because other researchers must repeat the study", "A larger number of images, in which individual people are less visible"],
          "Case data was collected for another purpose, and it contains private data of people who never agreed to research. Without names, photos and documents still identify them. If permission is not possible, published collections or your own test data are the way forward.", 4),
    ],
    sources=[
        ("NIST SP 800-86: Guide to Integrating Forensic Techniques into Incident Response", "https://csrc.nist.gov/pubs/sp/800/86/final"),
        ("Grajeda, Breitinger, Baggili: Availability of datasets for digital forensics (2017), abstract", "https://digitalcommons.newhaven.edu/electricalcomputerengineering-facpubs/72/"),
        ("Digital Corpora: 2009 M57-Patents Scenario", "https://digitalcorpora.org/corpora/scenarios/m57-patents-scenario/"),
        ("Digital Corpora: Terms of use", "https://digitalcorpora.org/about-digitalcorpora/terms-of-use/"),
        ("The Menlo Report: Ethical Principles Guiding Information and Communication Technology Research (2012)", "https://www.caida.org/catalog/papers/2012_menlo_report_actual_formatted/menlo_report_actual_formatted.pdf"),
        ("Choose an open source license: Non-Software Licenses", "https://choosealicense.com/non-software/"),
        ("Zenodo help: Manage versions", "https://help.zenodo.org/docs/deposit/manage-versions/"),
    ],
)
