# CSVLint diagnostics

Source: `server/src/features.js` (`diagnostics`), `server/src/csv.js` (parser).

Published on open and 300 ms after each edit. Off when `enable_auto_csv_lint` is false.

| Check | Severity | Message |
|---|---|---|
| Quoting error: unclosed quote, text after a closing quote, or `"` inside an unquoted field | Error | `Line N has formatting error: double quote chars are not consistent` |
| Field count differs from the header | Warning | `Number of fields is not consistent: record N has K fields, and record H has M fields` |
| Leading or trailing spaces in a field (only with `csv_lint_detect_trailing_spaces`) | Warning | `Leading/Trailing spaces detected: e.g. at line N. Run "Shrink" command to remove them` |

At most 5000 diagnostics per file. Comment lines are skipped.
