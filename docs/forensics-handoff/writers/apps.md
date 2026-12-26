# Databases, phone backups and small facts of the other families

Writer: `scripts/forensics_cases/lib/apps.py` (its docstrings describe every function). Reader: `frontend/src/engine/forensics/formats/apps.js` and `apps-*.js`.

## 1. A database with a write-ahead log

This example was run from the repository root, and the record ids below come from the reader.

```python
import sys; sys.path.insert(0, "scripts")
from forensics_cases.lib import apps

chat = apps.sqlite_file(
    ["CREATE TABLE messages(id INTEGER PRIMARY KEY, sent INTEGER, body TEXT)",
     ("INSERT INTO messages VALUES (?, ?, ?)", [(1, 1793782800000, "first"), (2, 1793782860000, "second"), (3, 1793782920000, "third")])],
    journal_mode="wal",                                       # the later changes stay in the log
    deletes=["DELETE FROM messages WHERE id = 2",
             ("INSERT INTO messages VALUES (?, ?, ?)", (4, 1793782980000, "only in the log"))],
)
files = chat.files("chat.db")                                 # {"chat.db": ..., "chat.db-wal": ...}: two evidence items or two members of a ZIP
assert chat.gone("messages", 2).ids == ["messages/2"]         # the main file still has the row, only the log deletes it
settings = apps.sqlite_file(["CREATE TABLE settings(section TEXT, name TEXT, value TEXT, PRIMARY KEY(section, name)) WITHOUT ROWID", ("INSERT INTO settings VALUES (?, ?, ?)", ("theme", "dark", "1"))])
notes = apps.sqlite_file(["CREATE TABLE notes(id INTEGER PRIMARY KEY, body TEXT)", ("INSERT INTO notes VALUES (?, ?)", [(n, f"note {n} " + "x" * 30) for n in range(1, 6)])], deletes=["DELETE FROM notes WHERE id = 3"])
```

| Record id in the workbench | Meaning |
| --- | --- |
| `messages/1` | row of a table, by its rowid |
| `messages/4@wal` | the row as it is after the write-ahead log was applied |
| `messages/20@journal` | the row as a rollback journal shows it |
| `settings/theme,dark` | row of a `WITHOUT ROWID` table, by its key values |
| `recovered/2-3970` | deleted row that is still complete in free space (page and offset) |
| `recovered/wal8-56` | the same in frame 8 of the log |
| `frame/2` | frame of the log, when the learner opens the log itself |
| `key/Account/Name` | value in a property list |

- `Database.files(name)` returns the main file together with its `-wal` or `-journal`. `Database.gone(table, key).ids` lists the record ids of a deleted row: use it instead of typing ids into claims and key evidence. The list is empty when a part of the row was overwritten.
- **A log is applied by itself only in two cases:** it lies in the same folder as the database (inside a ZIP, TAR or backup), or it is the only evidence item whose name fits exactly. Otherwise the learner chooses it in the Tables tab.
- `CHECKPOINT` as a later statement copies the log into the database, and the next change starts the log again from its beginning. This makes a log with two generations (DF-405).
- `journal_mode="hot"` gives a journal that SQLite would undo when it opens the database.
- One row can put several times on the timeline (sent, received, read).
- Ready-made schemas: `chromium_history`, `chromium_cookies`, `firefox_places`, `android_sms`, `android_contacts`, `messenger`, `ios_sms`. There is no writer for the history of Safari: build it with `sqlite_file`.

## 2. Phone backups

- `android_backup` writes an `.ab` file. A backup made by the system has the folder order `f`, `db`, `sp`: pass the files in this order. Several apps in one file work.
- `ios_backup` writes the folder with `Manifest.db`; `ios_file_id(domain, path)` gives the SHA-1 file name.
- `archive` writes a keyed archive, `shared_prefs` the settings of an Android app, `plist` and `bplist` property lists.

## 3. Firmware (`lib/firmware.py`)

- The viewer has the tabs "Device starts" (`firmware.uart`: starts, reset reasons, one anchor line gives UTC times) and "Compare" (`firmware.compare`: two application images or two dumps).
- In `firmware.uart` the field `boot` counts from 0; the `run` column of the records counts from 1.

## 4. Cloud and containers (`lib/cloud.py`)

- `gz()` writes a fixed gzip header, so that builds are the same with every Python version. Use it instead of `gzip.compress`.
- `trail_digest(..., home=region)` writes a digest file whose hash values are right and whose signature is missing.
- Image names with a registry host stay as they are.

## 5. Text logs, decoder, correlation

- The filter of a record view accepts texts such as `11:40` and `web:5.4`, and label keys with a slash.
- The Decoder has the step "XOR with a key". In a proof: `("decode.run", {..., "steps": [{"id": "xor", "key": "4b 1e"}]}, …)`.
- `records.correlate` is the correlation rule: so many matching rows in a time window, grouped by a field, over one or several sources. Its results link to the rows.
- The README inside a pack lists the hash values that were recorded at the acquisition. The build writes it.
