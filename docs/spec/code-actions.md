# Code actions: Align, Shrink, Copy, Set header

Source: `server/src/features.js` (`codeActions`, `align`, `shrink`, `markdown`, `excel`), `server/src/clipboard.js`.

Open with `cmd-.` (`editor: toggle code actions`) anywhere in a CSV file.

| Action | Effect |
|---|---|
| Virtual align columns / Undo virtual align | Toggles [virtual alignment](virtual-alignment.md) for this file. The file is not changed. |
| Align columns with spaces | Rewrites the file: each field padded to its column width, one space after each separator, numeric columns right-aligned on the decimal point. Keeps comments, line endings and the final newline. |
| Shrink columns (trim spaces) | Rewrites the file with leading and trailing spaces removed from every field. Undoes Align. |
| Copy table as Markdown | Copies the table (or the selected lines) to the clipboard as a Markdown table. |
| Copy for Excel / Sheets | Copies the table (or the selected lines) as tab-separated text that pastes into cells. |
| Use line N as header | Uses the record under the cursor as the header for hover names and lint, until the file is closed. Not offered on the current header or the first line. |
| Use line 1 as header (default) | Shown after choosing another line or "No header line". Goes back to the first non-comment record. |
| No header line | Treats every line as data: hover shows only `Col N`, numeric alignment includes the first line, and lint compares field counts with the first record. |

Align and Shrink send one small edit per run of inserted or removed spaces, not a whole-file replacement, so the cursor and scroll position stay where they were. Align and Shrink are not offered while the file has quoting errors. Copy refuses files with quoting errors, multiline fields, or a varying field count, with upstream's messages.

The clipboard is written by the server process: `pbcopy` on macOS, PowerShell `Set-Clipboard` on Windows, and `wl-copy`, `xclip` or `xsel` on Linux. Zed shows the result as a notification.
