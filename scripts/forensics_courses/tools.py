"""Guides to twelve established forensic tools (docs/DIGITAL_FORENSICS_PRD.md §9). The generator writes them into content/digital-forensics.json.

One constant per tool, collected in TOOLS in the order of meta.TOOL_IDS. features/forensics/ToolGuides.jsx shows them as plain text, so there is no Markdown here.

``exercise.expected`` is what the tool really printed for the evidence pack that the page offers. A line in square brackets says where lines were left out.
``exercise.provenance`` names tool, version, system and date of the run. When nobody ran the tool, it says "Not run by us", and ``expected`` repeats what the
documentation of that version promises. Never edit an output by hand: run the command again on the current pack and copy the result.
"""

CHECKED = "2026-12-25"

EXIFTOOL = {
    "id": "exiftool", "title": "ExifTool", "use": "Metadata analysis",
    "summary": "ExifTool lists the metadata that programs and cameras store inside files, for example EXIF fields, document properties and PDF dates. It reads one file or a whole folder. It does not say whether a value is true: every one of these fields can be edited, also with ExifTool itself.",
    "license": "Same terms as Perl (GPL or Artistic License)", "homepage": "https://exiftool.org/", "version": "13.71", "released": "2026-12-23", "checkedAt": CHECKED,
    "systems": ["windows", "macos", "linux"],
    "install": [
        {"system": "windows", "text": "Download exiftool-13.71_64.zip through the official site and compare its SHA-256 value with checksums.txt on the same site. The archive brings its own Perl. Unpack it, rename exiftool(-k).exe to exiftool.exe, and keep the folder exiftool_files beside the program: without that folder it does not start. Add the folder to PATH, or type the full path of the program.",
         "command": "Get-FileHash .\\exiftool-13.71_64.zip -Algorithm SHA256\nRename-Item '.\\exiftool(-k).exe' exiftool.exe\n.\\exiftool.exe -ver"},
        {"system": "macos", "text": "macOS brings Perl, so the full archive runs from any folder without an installation and without administrator rights. The program needs the folder lib beside it. The package ExifTool-13.71.pkg installs the command into /usr/local/bin, but it has no Apple developer signature, so macOS stops it at the first start. Homebrew offered 13.68 on 25 December 2026, which is the latest production release.",
         "command": "shasum -a 256 Image-ExifTool-13.71.tar.gz\ntar -xzf Image-ExifTool-13.71.tar.gz\ncd Image-ExifTool-13.71\n./exiftool -ver"},
        {"system": "linux", "text": "The full archive needs only Perl 5.005 or later. The packages of the distributions are older: Debian 13 has version 13.25 and Ubuntu 26.04 has 13.50. They are good enough for this exercise. For a new camera model or file type take the archive from the official site.",
         "command": "sha256sum Image-ExifTool-13.71.tar.gz\ntar -xzf Image-ExifTool-13.71.tar.gz\n./Image-ExifTool-13.71/exiftool -ver\n\n# or the older package of Debian and Ubuntu\nsudo apt install libimage-exiftool-perl"},
    ],
    "check": {"command": "exiftool -ver", "expected": "The command prints the version number, here 13.71. With a higher number, read the version history on the official site for changes in the tags that you use."},
    "exercise": {
        "pack": "lab-file-room", "title": "Formats and camera times in the File Room",
        "steps": [
            "Unpack the sample evidence and hash the five evidence files. Compare the values with README.txt, which repeats the acquisition record. macOS: shasum -a 256 evidence/*/*. Linux: sha256sum evidence/*/*. PowerShell: Get-ChildItem evidence -Recurse -File | Get-FileHash.",
            "Copy evidence/EV-001/file-room.zip into a new folder, unpack the copy there and open a terminal in that folder. It now contains the folder FileRoom.",
            "Run the first command. It prints one line per file: the type that ExifTool detected, and three time fields. Compare the type with the extension of each file. holiday.jpg is a ZIP archive.",
            "Look at the last line, scan_0091.txt. ExifTool says TXT, the browser lab says PDF. Copy the file to a name with a neutral extension and run ExifTool on the copy, as in the second and third command. Now it reports PDF.",
            "Run the last command and find DateTimeOriginal and OffsetTimeOriginal. Convert the camera time to UTC: 16:05:33 minus 7 hours is 09:05:33 UTC on 14 May 2026. Compare the result with your answer in the browser lab.",
            "Look at press-2.jpg in the first table. It has a camera time but no offset. Write the time down with the remark that its zone is unknown, and do not convert it.",
            "Hash the evidence files again and note both results, the ExifTool version and the commands in your record.",
        ],
        "command": "exiftool -r -csv -fileOrder FileName -FileType -PNG:CreationTime -DateTimeOriginal -OffsetTimeOriginal FileRoom\ncp FileRoom/Scans/scan_0091.txt scan_0091.bin\nexiftool -G1 -s -FileType -PDF:all scan_0091.bin\nexiftool -a -G1 -s -EXIF:all -Composite:SubSecDateTimeOriginal FileRoom/Photos/loading-dock.jpg",
        "expected": """SourceFile,FileType,CreationTime,DateTimeOriginal,OffsetTimeOriginal
FileRoom/Artwork/holiday.jpg,ZIP,,,
FileRoom/Orders/invoice-1182.pdf,PDF,,,
FileRoom/Templates/letterhead.docx,DOCX,,,
FileRoom/Photos/loading-dock.jpg,JPEG,,2026:05:14 16:05:33,+07:00
FileRoom/Orders/order-1182.txt,TXT,,,
FileRoom/Orders/order-1183.txt,TXT,,,
FileRoom/Orders/order-1184.txt,TXT,,,
FileRoom/Artwork/poster-final.png,PNG,2026-05-06T03:12:40Z,,
FileRoom/Artwork/poster-proof.png,PNG,2026-05-13T07:44:10Z,,
FileRoom/Photos/press-2.jpg,JPEG,,2026:05:12 09:41:02,
FileRoom/Templates/readme.txt,TXT,,,
FileRoom/Scans/scan_0091.txt,TXT,,,
    6 directories scanned
   12 image files read

[File]          FileType                        : PDF
[PDF]           PDFVersion                      : 1.4
[PDF]           Linearized                      : No
[PDF]           PageCount                       : 1
[PDF]           Title                           : Scan 0091
[PDF]           Author                          : ARCHIVE-PC
[PDF]           Producer                        : DeskScan 3
[PDF]           CreateDate                      : 2026:05:11 15:20:00+07:00
[PDF]           ModifyDate                      : 2026:05:11 15:20:00+07:00

[IFD0]          Make                            : Orbita
[IFD0]          Model                           : Orbita K2
[IFD0]          Software                        : K2 1.4
[IFD0]          ModifyDate                      : 2026:05:14 16:05:33
[ExifIFD]       DateTimeOriginal                : 2026:05:14 16:05:33
[ExifIFD]       CreateDate                      : 2026:05:14 16:05:33
[ExifIFD]       OffsetTime                      : +07:00
[ExifIFD]       OffsetTimeOriginal              : +07:00
[Composite]     SubSecDateTimeOriginal          : 2026:05:14 16:05:33+07:00""",
        "provenance": "Captured from ExifTool 13.71 with Perl 5.34.1 on macOS 26.6 (Apple silicon), 26 December 2026. Complete output of the ExifTool commands; the empty lines between them were added.",
    },
    "differences": [
        {"topic": "How the format is found", "lab": "The lab looks only at the bytes. It uses the extension to say that name and content disagree.",
         "tool": "ExifTool first tries the type that the extension suggests. A PDF that contains only readable characters passes as text when its name ends in .txt, so the type TXT for such a file has to be checked under another name."},
        {"topic": "Number of formats and fields", "lab": "The lab reads a small set: camera model, times, offsets and GPS position from JPEG files, core properties of Office files, the information dictionary of PDF files and text entries of PNG pictures.",
         "tool": "ExifTool knows thousands of tags, including maker notes and thumbnails. It hides duplicate and unknown tags until you add -a and -u."},
        {"topic": "Times and zones", "lab": "The lab keeps the raw value and converts it to UTC only when an offset is known.",
         "tool": "ExifTool prints most times as they are stored. For times of the filesystem, such as FileModifyDate, it uses the time zone of the computer on which it runs, so two examiners can see different hours for one file."},
        {"topic": "Writing to files", "lab": "No operation of the lab can change an original.",
         "tool": "ExifTool also writes metadata. An argument with an equals sign, such as -Artist=Name, changes the file and keeps a copy with the ending _original. Work on a copy, and check every command before you press Enter."},
    ],
    "troubleshooting": [
        {"problem": "Windows says that exiftool is not recognized as a command.", "fix": "The program is still called exiftool(-k).exe, or its folder is not in PATH. Rename it to exiftool.exe and type the full path once to test it. The (-k) in the old name makes the program wait for a key, which is meant for a double-click."},
        {"problem": "ExifTool stopped working after the .exe file was moved to another folder.", "fix": "Move the folder exiftool_files to the same place. It contains Perl and the libraries of the program."},
        {"problem": "macOS says that it could not verify ExifTool-13.71.pkg.", "fix": "The author does not pay for an Apple developer signature. The full archive avoids the installer: it runs with the Perl of macOS. If you need the package, compare its SHA-256 value with checksums.txt first, and then allow this one file with Open Anyway under System Settings, Privacy & Security. Do not lower the setting for all programs."},
        {"problem": "A command from the documentation fails on Windows with an error about a file that was not found.", "fix": "The examples use single quotes. The Windows command prompt needs double quotes around arguments that contain spaces or characters such as < and >."},
        {"problem": "Another tool shows a field twice, and ExifTool shows it once.", "fix": "Add -a to see duplicate tags and -G1 to see the group that each value comes from. In the photograph of this exercise the group IFD0 stores ModifyDate, and ExifIFD stores the time of the picture."},
    ],
    "sources": [
        {"title": "ExifTool by Phil Harvey", "url": "https://exiftool.org/"},
        {"title": "Installing ExifTool", "url": "https://exiftool.org/install.html"},
        {"title": "ExifTool application documentation", "url": "https://exiftool.org/exiftool_pod.html"},
        {"title": "Checksums of the distribution packages", "url": "https://exiftool.org/checksums.txt"},
        {"title": "EXIF tags", "url": "https://exiftool.org/TagNames/EXIF.html"},
    ],
}

TOOLS = [EXIFTOOL]
