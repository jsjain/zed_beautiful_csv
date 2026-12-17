# Virtual alignment

Source: `server/src/features.js` (`inlayHints`, `ColumnStat`). Port of upstream VirtualAlign.

Columns are lined up with inlay hints, so the file is not changed.

- Zed shows inlay hints only when they are enabled: `"inlay_hints": { "enabled": true }` (globally or per language).
- Column widths are computed over all single-line, non-comment records without quoting errors, and cached per document version. Only hints inside the visible range are returned.
- Text column: a hint after the field pads it to the column's max width. Nothing is added after a record's last field.
- Numeric column (every non-empty, non-header value matches `-?\d+(\.\d+)?`): values are aligned on the decimal point, with a hint before the field and one after it.
- Width counts East Asian wide characters as 2 when `double_width_alignment` is on.
- Padding uses `·` (`virtual_alignment_char: "middot"`) or spaces (`"space"`).
- Records spanning several lines are not aligned.
- Off by default, like upstream. Turn it on per file with the `cmd-.` action "Virtual align columns", and off with "Undo virtual align" (upstream VirtualAlign / VirtualShrink). `virtual_alignment: true` starts every file aligned. Changing settings resets the per-file toggles.
