"""DF-403 Advanced Memory Research."""

from ..dsl import artifact, case_note, challenge, course, flow, layout, lesson, q

# Tested with Volatility 3 2.28.2 on the public Windows 10 test image of the Volatility project and on our synthetic memory image.
PARENT_CHECK = '''\
import datetime
from volatility3.framework import interfaces, renderers
from volatility3.framework.configuration import requirements
from volatility3.framework.objects import utility
from volatility3.plugins.windows import pslist

class ParentCheck(interfaces.plugins.PluginInterface):
    """Compares each parent id with the linked process list."""

    _required_framework_version = (2, 0, 0)
    _version = (1, 0, 0)

    @classmethod
    def get_requirements(cls):
        return [
            requirements.ModuleRequirement(name="kernel", description="Windows kernel",
                                           architectures=["Intel32", "Intel64"]),
            requirements.VersionRequirement(name="pslist", component=pslist.PsList, version=(3, 0, 0)),
        ]

    def _generator(self):
        procs = list(pslist.PsList.list_processes(self.context, self.config["kernel"]))
        born = {int(p.UniqueProcessId): int(p.CreateTime.QuadPart) for p in procs}
        for p in procs:
            parent = int(p.InheritedFromUniqueProcessId)
            if parent not in born:
                finding = "parent not in list"
            elif born[parent] > int(p.CreateTime.QuadPart):
                finding = "parent is younger"
            else:
                continue
            yield 0, (int(p.UniqueProcessId), parent, utility.array_to_string(p.ImageFileName),
                      p.get_create_time(), finding)

    def run(self):
        return renderers.TreeGrid([("PID", int), ("PPID", int), ("Process", str),
                                   ("Created", datetime.datetime), ("Finding", str)], self._generator())

# Saved as plug/parentcheck.py, started with: vol -p plug -f win10.dmp -s symbols parentcheck.ParentCheck'''

COURSE = course(
    "DF-403",
    summary="Look behind the plugins of Volatility 3: layers, symbol tables and objects, a small plugin of your own, the uncertainty of carved structures, and a validation that reports errors with numbers.",
    objectives=[
        "Explain how a layer, a structure template and an offset become an object, and follow an address through the page tables.",
        "Write a Volatility 3 plugin with requirements, a _generator method and a TreeGrid.",
        "Judge carved kernel structures by independent references and name the sources of false hits.",
        "Validate a plugin with images of known state and report precision, recall and open cases.",
    ],
    lessons=[
        lesson(
            "Layers, symbol tables and objects",
            [
                "A Volatility plugin does not read a file. It asks the framework for an object, and the framework combines a layer that delivers bytes, a template that describes a structure, and an offset. All of them belong to a context that is passed through every function. A data layer contains stored bytes. A translation layer maps its addresses to a lower layer: the layer of a crash dump maps physical addresses to file offsets, and the Intel layer maps virtual addresses to physical ones. An address without the name of its layer is therefore incomplete.",
                "The Intel layer follows the page tables that you know from Memory Forensics I. For 4-level paging it takes nine bits of the address as an index into each of four tables and the last twelve bits as the offset in a page of 4 KB. Volatility reads a page if the valid bit is set. For Windows it also accepts entries in transition (bit 11 set, bit 10 clear), because the content is still in RAM. Without the page file, an entry that refers to it cannot be resolved, and the access raises an InvalidAddressException.",
                "The symbol table contains the structure types with the offset and type of each member, and the addresses of global variables relative to the start of the kernel. A module connects this table with a layer and a base address, so that a plugin can write kernel.object or kernel.get_symbol and use relative addresses. Numbers become ordinary Python integers. Their bytes are read once, when the object is constructed, and stay the same after that. The attribute vol of an object holds its layer, its offset and its size, which you need for a report.",
                "An object can be stored in one layer and refer to another. If you find an _EPROCESS by scanning physical memory, its pointers still contain virtual addresses. The argument native_layer_name tells the framework to which layer these pointers belong. Without it, the framework follows them in the physical layer and reads something unrelated. Before you write a plugin, look at the structures interactively. In volshell, dt prints a type with its offsets, db prints bytes, and dis disassembles them.",
            ],
            example="Virtual address 0xFFFF840F6F629080 (public test image, _EPROCESS of process 408), tables from 0x6D4000\n\nTable   Index   Entry at      Value                 Leads to\nPML4    0x108   0x006D4840    0x0A000000010BE863    table at 0x010BE000\nPDPT    0x03D   0x010BE1E8    0x0A000000017BF863    table at 0x017BF000\nPD      0x17B   0x017BFBD8    0x0A0000002F194863    table at 0x2F194000\nPT      0x029   0x2F194148    0x8A00000030DBEA63    page  at 0x30DBE000\nOffset  0x080                                       physical address 0x30DBE080\n\nLayer of the crash dump: physical address 0x30DBE080 is stored at file offset 0x2DB86080\nLast entry: bit 0 = 1 (valid), bit 6 = 1 (written), bit 63 = 1 (not executable)\n\nThree numbers describe the same bytes. A report has to say which layer each number belongs to.",
            pitfall="Do not compare offsets from two plugins before you know their layers. psscan can print virtual or physical offsets, depending on an option, and a hexadecimal editor shows file offsets. In a crash dump even the physical address and the file offset differ, as the example shows.",
            check=q("Your code finds a process object in the physical layer. The name and the id are correct, but following ActiveProcessLinks gives nonsense. What do you check first?",
                    "Whether native_layer_name was set to the virtual layer of the kernel",
                    ["Whether the symbol table belongs to another version of Windows", "Whether the process was hidden by a change of its list entries", "Whether the image was damaged at the position of this process"],
                    "Correct values inside the structure show that offsets and table fit. The pointer is a virtual address and must be resolved in the virtual layer. Only after this check does a damaged or changed list become a question.", 1),
            diagram=flow("From an address to a value", "Six stages: the context holds everything, a module names table and layer, the template gives the structure, the offset selects the place, the layer delivers bytes, and the object returns the value.",
                         [("Context", "layers, symbol tables and modules"), ("Module", "kernel: table, layer and base address"), ("Template", "type _EPROCESS with its members"), ("Offset", "place in this layer"), ("Layers", "virtual, physical, file"), ("Value", "integer, text or time with its origin")]),
        ),
        lesson(
            "A small plugin: requirements, generator, TreeGrid",
            [
                "A plugin is a Python class that inherits from PluginInterface. Its class method get_requirements lists what it needs. The framework tries to fulfil these requirements before the start and stores the results under their names in self.config. For a Windows plugin, a ModuleRequirement for the kernel is enough to obtain layers and symbols. A VersionRequirement protects you from changes in other components: the major version must be equal and the minor version equal or higher. In 2.28.2, pslist has version 3.0.1. A plugin that asks for version 2.0.0 is not started and gives no wrong rows.",
                "The method _generator does the work. It yields one pair per row: the level in the tree, with 0 for the top, and a tuple with one value per column. Convert framework objects into plain values, for example with int or utility.array_to_string. The example takes the processes from pslist through the class method list_processes, stores the creation time for every id, and compares each process with its parent. This is only a rule about two fields. Calling the result hidden or malicious would be your interpretation, and the plugin should not print it.",
                "The method run returns a TreeGrid with column names, column types and the generator. The user chooses the output with -r, so a plugin contains no print call. If a value has the wrong type, the TreeGrid stops with a TypeError. Mark a value that you could not read with renderers.UnreadableValue(). A 0 or an empty text in its place would look like data. Addresses belong in a column of the type format_hints.Hex, and times in a column of the type datetime.",
                "Load your plugin with -p and its directory. The framework imports every Python file it finds there, so use only code that you have read. Plan for damaged structures: catch InvalidAddressException for a single object, count it, and continue with the next one. Report this number together with the rows, because a plugin that silently skips objects looks complete and is not. The short example leaves this out. Put useful parts into class methods with parameters, so that another plugin can call them, and raise _version when their behaviour changes.",
            ],
            example=PARENT_CHECK,
            pitfall="A dictionary with the process id as its key keeps one entry per id. If an ended process is still linked and its id was given to a new one, the second overwrites the first, and the comparison uses the wrong time. Test such a case, or store a list of processes for each id.",
            check=q("In one process, your plugin cannot read the creation time. What should the row contain in this column?",
                    "An UnreadableValue, so that the gap is visible",
                    ["The value 0, because it is easy to filter later", "The time of the image, as the best possible estimate", "Nothing, because the row should be left out entirely"],
                    "A marker for an absent value keeps the row and shows that something is missing. A 0 would be printed as a date, an estimate would be invented, and a missing row would hide the process.", 2),
            diagram=flow("The life of a plugin call", "Five stages: the class states its requirements, the framework fulfils them and fills the configuration, the generator yields rows, the TreeGrid checks the types, and the renderer writes the output.",
                         [("get_requirements", "kernel module, versions, options"), ("Configuration", "found by the framework, read from self.config"), ("_generator", "yields level and values"), ("TreeGrid", "columns with types"), ("Renderer", "text, CSV or JSON, chosen with -r")]),
        ),
        lesson(
            "Carved structures and their uncertainty",
            [
                "Scanning is a decision about bytes: does this place look enough like the structure? Each test removes false hits and can also remove true ones. In the public test image win-10_19041-2025_03.dmp, the text Proc occurs 2,459 times in the kernel layer. After the tests for block size and pool type 1,651 places remain. A plausible object header and a plausible _EPROCESS leave 121. The first number is large because the tag consists of four ordinary letters. If you change a limit, count again at every stage, and you see what the change costs.",
                "A weak description produces convincing errors. windows.modscan prints a module in this image that does not exist. The plugin searches for the tag MmLd, and these four bytes also occur inside an instruction of the kernel. The disassembly in the example explains the hit: the instruction loads the tag as the third argument for ExAllocatePoolWithTag, the function that allocates such entries. The assumed header begins at an address that is not a multiple of 16, and the base of the module is not a multiple of 4,096. Two simple tests would have removed this row.",
                "Missed structures cannot be seen in the output. The memory was given to another object, a field was cleared when the object was released, or a new build uses another size. A test that was correct for running processes can fail for ended ones. State for which state of an object a rule was made. Research on signatures therefore examines two questions separately: how often does random data fulfil the rule, and which real objects do not fulfil it?",
                "Evidence for a carved object grows with independent references. A plausible name and a plausible time come from the same small block of bytes, so one error can affect both. The evidence is stronger if a thread points to the process, if a handle table contains it, or if a child process names its id. Quote the layer, the offset, the raw bytes and the tests that were passed. Then grade the statement in words: referenced by other structures, plausible without a reference, or fragment with contradictions.",
            ],
            example="A wrong row of windows.modscan, public test image\n\nOffset          Bytes                 Instruction\nf80436391330    66 44 89 03           mov   word ptr [rbx], r8w\nf80436391334    41 b8 4d 6d 4c 64     mov   r8d, 0x644c6d4d         4d 6d 4c 64 = \"MmLd\"\nf8043639133a    e8 d1 5c 64 00        call  0xf804369d7010          ExAllocatePoolWithTag\nf8043639133f    48 89 43 08           mov   qword ptr [rbx + 8], rax\n\nTag at           ...336, so the assumed pool header would begin at ...332\nHeader test      0x332 is not a multiple of 0x10, but pool headers on x64 always are\nBase address     0xccccccebebc0, not a multiple of 0x1000\nPlace            inside ntoskrnl.exe (0xf8043601f000 to 0xf80437065000), not in a pool\nResult           false hit: the code that allocates module entries contains their tag",
            pitfall="Do not repair a scanner by adding tests until only the expected rows remain. Each new test fits the image in front of you. Write down why a test must hold for the structure in general, and measure on other images what it removes.",
            check=q("Hit 1 passes all tests of a scanner, but no other structure refers to it. Hit 2 has a damaged name, but two threads point to it and a child names its process id. Which one is better supported?",
                    "Hit 2, because separate structures refer to it",
                    ["Hit 1, because it passed every single test of the scanner", "Both equally, because each of them has one weakness", "Neither, because carved structures have no value as evidence"],
                    "Tests inside one structure show that the bytes are plausible. References from other places are independent, because damage or chance would have to produce the same address several times. The damaged name belongs in the report as well.", 3),
            diagram=layout("What remains of 2,459 hits", "The strip shows the stages of the process scan in the test image: hits of the tag, places with suitable size and pool type, plausible processes, and processes that are also linked.",
                           [("Tag found", "2,459 places with the text Proc", 40, "free"), ("Header fits", "1,651 with size and pool type", 28, "meta"), ("Object plausible", "121 processes", 18, "data"), ("Also linked", "120 processes", 14, "key")]),
        ),
        lesson(
            "Validation with known images",
            [
                "A plugin that runs is not yet validated. Agreement with another plugin helps only if the two take different paths. ParentCheck receives its processes from pslist, so agreement between them tests nothing but the output. You need a reference that does not come from the image: a log of process starts and ends, or a script that records what it does before the memory is acquired. Public test images are useful for checking the software, but often nobody recorded the exact state of the system.",
                "Write down the question before you test. ParentCheck should list processes whose parent no longer runs. Then build cases for it: a parent that ended, a parent that ended but is still linked, a process id that was used twice, a process without a parent, an unreadable structure, and a process whose parent still runs and which must not be reported. Use several builds, because offsets and habits of the system differ. Keep the expected output of each image as a file, and repeat the comparison after every change of the plugin or the framework.",
                "Count three things: correct rows, false rows and missed cases. Precision is the share of correct rows among all rows. Recall is the share of found cases among all cases that exist. In the example, 7 of 9 rows are correct, and 7 of 8 cases are found. Such small numbers are uncertain. The 95 percent interval for a recall of 7 out of 8 reaches from 53 to 98 percent (Wilson method). State the counts together with the percentage, and never print a recall if you do not know the number of real cases.",
                "A validation report names the plugin with version and hash, the framework, the images with hashes and builds, the reference, the counts and all known errors. Explain errors that are typical for every system, such as the row for System, but keep them visible. If you suppress them in the code, a later reader cannot see the decision. Forensic Tool Development covers tests and releases in more depth, and Anti-Forensics & Evidence Reliability Research explains how such numbers enter an expert opinion.",
            ],
            example="Question: which processes have a parent that no longer runs?   Public test image, 120 linked processes\n\nParentCheck reports 9 rows\n  488, 572 (parent 476)   556, 612 (parent 548)   3576, 3616 (parent 3568)     correct, 6 rows\n  7352 (parent 408, found by psscan with an exit time)                         correct, 1 row\n  4 System (parent 0)                                                          false, it has no parent\n  72 Registry (parent 4), created 17:47:55, System 17:48:02                    false, System is running\n\nNot reported\n  4912 explorer.exe (parent 4832 userinit.exe, ended 17:50:32, still linked)   missed\n\nPrecision  7 / 9 = 78 %        Recall  7 / 8 = 88 %\n\nLimits: the reference values come from the same image, and the parents 476, 548 and 3568 are counted\nas ended because these copies of the Session Manager normally exit after starting their children.",
            pitfall="Do not tune a rule and measure it on the same image. A change that finds explorer.exe raises the recall in this table by construction. Whether the changed plugin is better can be seen only on images that you did not use while you were writing it.",
            check=q("ParentCheck does not report explorer.exe, whose parent has ended but is still linked. Which change fits the question of the plugin?",
                    "Also report a process if its linked parent has an exit time",
                    ["Report explorer.exe by name, because it is a known exception", "Report each process that is younger than its parent process", "Take the processes from psscan and leave the rule unchanged"],
                    "The rule tests only whether the parent is in the list, but the question is whether it still runs. The exit time answers that. A fixed name repairs one row, almost every process is younger than its parent, and a scan would find the ended parent as well.", 4),
            diagram=flow("Four levels of a plugin test", "Four stages of increasing value: the plugin runs, it repeats a saved output, it agrees with an independent method, and it agrees with a recorded state of the system.",
                         [("It runs", "no error on several builds"), ("It repeats", "same rows as the saved output"), ("It agrees", "with a method that uses another path"), ("It matches", "a state that was recorded outside the image")]),
        ),
    ],
    artifacts=[
        artifact("Page table entry", "Physical memory, reached from the DTB of a process", "State, frame number and rights of one page at the time of the copy.", "Table and page are copied at different moments, so the entry can be older or newer than the content."),
        artifact("Kernel identity", "PDB name, GUID and age in the kernel image and in the ISF file", "Which structure layout belongs to this image.", "It shows that the table fits, not that your plugin reads the right member."),
        artifact("Pool allocation", "Kernel layer, header with block size, type and tag", "A place where an object of a certain type may be stored.", "The tag is ordinary text, and the same bytes occur in code and data."),
        artifact("References between objects", "Threads, handle tables, parent ids, lists", "Independent support for a carved object.", "A reference can be older than the present content of the address."),
        artifact("Saved configuration", "JSON file of --save-config", "Layers, kernel address, DTB and symbol table that were used in a run.", "It contains neither the results nor a hash of the image."),
        artifact("Plugin source and version", "Python file with hash, _version and required versions", "The exact rule that produced a table of results.", "Correct code does not show that the rule fits the question."),
        artifact("Validation record", "Images, reference, expected output, counts", "Known errors and the conditions under which they were measured.", "It covers the tested builds and cases only."),
    ],
    note=case_note(
        "A scanner that missed ended processes",
        "In 2009 Brendan Dolan-Gavitt and three co-authors asked which fields of the Windows process structure are suitable for finding processes in memory. They worked with 32-bit Windows XP. While 20 programs ran, 32 of the 221 fields of _EPROCESS were never accessed, and 72 were accessed for every program. From the values of 184 processes in four images they derived constraints for fields that the system really needs, and generated a scanner for Volatility. On two images from NIST, this scanner and two existing tools found every process without a false positive. The new scanner, however, missed ended processes that the other two reported. The cause was that Windows sets the two fields of the security token to zero when a process ends. After the authors removed these two constraints, the ended processes were found, again without false positives.",
        "Every constraint had a good reason, and the result still had a gap, because the training data contained no ended processes. The authors conclude that a training set has to represent the full range of objects that you want to detect.",
        ("Dolan-Gavitt, Srivastava, Traynor and Giffin: Robust Signatures for Kernel Data Structures (CCS 2009)", "https://www.cc.gatech.edu/~brendan/ccs09_siggen.pdf"),
    ),
    challenge=challenge(
        "In The Distributed Intrusion, one question about the memory evidence is not answered by any supplied plugin output. State this question in one sentence, write or change a small plugin that answers it, and validate the plugin before you use its result in the case.",
        ["The question names the objects, the rule and the fields that are needed.", "The plugin states its requirements and versions and marks unreadable values.", "At least two images were tested, one of them without the property that is searched for.", "Correct rows, false rows and missed cases are counted, and the reference is described.", "The result in the case is worded with the known errors of the plugin."],
    ),
    practice=[
        q("Your plugin contains a VersionRequirement for pslist with version (2, 0, 0). The installed pslist has version 3.0.1. What happens?",
          "The requirement is not fulfilled, because the major version differs",
          ["The plugin runs, because 3.0.1 is higher than the required 2.0.0", "The plugin runs, but it receives the rows in the format of version 2", "The framework loads the older pslist from its internet repository"],
          "A new major version marks a change that can break callers, for example other parameters. The check stops the plugin before it produces doubtful rows. After you have adapted the code, you can require version 3.", 2),
        q("A page table entry has bit 0 clear, bit 11 set and bit 10 clear. How does Volatility 3 treat this address in a Windows image?",
          "It reads the page, because the content is still in RAM",
          ["It returns zeros, because the page was never used before", "It raises an exception, because the valid bit is not set", "It searches the page file, because the page was moved there"],
          "This combination marks a page in transition. The process lost the page, but the frame still holds the content. The framework treats the entry as readable for Windows. An address in the page file needs that file as another layer.", 1),
        q("A colleague adds the test that the exit time must be zero. On ten images the scanner now has no false hits. What did this change cost?",
          "The ended processes, which the scanner no longer finds",
          ["Nothing, because ten images without a false hit are enough evidence", "The processes of other users, whose exit time is always hidden", "Only speed, with one more calculation for every place in memory"],
          "The test removes all objects with an exit time, true ones included. Precision rose and recall fell. Whether this is acceptable depends on the question, and the report has to name the decision.", 3),
    ],
    exam=[
        q("A report quotes the offset 0x30DBE080 for a process object. A second examiner opens the image file at this offset and finds other bytes. What is the most likely reason?",
          "The offset belongs to the physical layer and not to the file",
          ["The image was changed after the first report was written", "The second examiner read the bytes in the wrong order", "The process ended, and its memory was overwritten later"],
          "In a crash dump, headers and gaps shift the content, so a physical address and a file offset differ. The report should have named the layer. An image file does not change while it is stored, which its hash can show.", 1),
        q("For four processes a plugin prints the parent id 0. The code catches InvalidAddressException and then yields 0. What is wrong?",
          "An unreadable field looks like a real value",
          ["The exception must stop the plugin at once", "The parent id must be printed as hexadecimal", "The four processes are children of the kernel"],
          "0 is a value that occurs in reality, for example as the parent of System. The reader cannot separate the two cases. An UnreadableValue keeps the row and shows that the field could not be read.", 2),
        q("modscan lists a driver without a name. The tag lies at an address in ntoskrnl.exe, and the base is not a multiple of 4,096. How do you report this row?",
          "As a false hit, with the bytes and the two failed conditions",
          ["As a hidden driver, with the comparison of both plugin outputs", "As an unloaded driver whose name was already removed", "Not at all, because wrong rows only confuse the later reader"],
          "Entries of modules are stored in pool memory, and modules start at page boundaries. Both conditions fail here. Documenting the row prevents the next examiner from treating the same difference as a hidden driver.", 3),
        q("A new plugin takes its processes from pslist and agrees with it for all 120 processes. The author writes that the plugin is validated. What is your objection?",
          "Both results come from the same list, so an error would agree too",
          ["None, because 120 equal results are a sufficiently large number", "The comparison should use psscan, which is correct in all cases", "The comparison needs the same plugin on a computer with more RAM"],
          "If the list is incomplete, both outputs are incomplete in the same way. A validation needs a reference on another path, best of all a recorded state. psscan is another path, but it has false and missed hits of its own.", 4),
        q("A laboratory test contains 60 recorded cases. The plugin prints 44 rows, and 41 of them are in the record. What do you report?",
          "Precision 41 of 44, recall 41 of 60, and 19 cases missed",
          ["Precision 41 of 60, recall 41 of 44, and 3 cases missed", "An accuracy of 93 percent, because 41 of 44 are correct", "A recall of 73 percent, because 44 of 60 were printed"],
          "Precision relates the correct rows to all rows, and recall relates them to all real cases. The single value of 93 percent hides that almost a third of the cases was not found. The missed cases should be examined for a common cause.", 4),
    ],
    sources=[
        ("Volatility 3 documentation: Volatility 3 Basics", "https://volatility3.readthedocs.io/en/latest/basics.html"),
        ("Volatility 3 documentation: How to Write a Simple Plugin", "https://volatility3.readthedocs.io/en/latest/simple-plugin.html"),
        ("Volatility 3 documentation: Writing more advanced Plugins", "https://volatility3.readthedocs.io/en/latest/complex-plugin.html"),
        ("Volatility 3 documentation: Changes between Volatility 2 and Volatility 3", "https://volatility3.readthedocs.io/en/latest/vol2to3.html"),
        ("Volatility 3 test data (public memory images)", "https://github.com/volatilityfoundation/volatility3-test-data"),
        ("Intel 64 and IA-32 Architectures Software Developer's Manual, Volume 3A: paging (PDF)", "https://cdrdv2.intel.com/v1/dl/getContent/671190"),
    ],
)
