# Hover: column info

Source: `server/src/features.js` (`hover`).

Hovering a field shows upstream's short report as plain text:

- `Col 2: price` when `enable_tooltip_column_names` is on and the header has that column,
- `Col 2` otherwise,
- `Comment` on a comment line (see `comment_prefix`).

The header name is trimmed and cut to 25 characters plus `...`. The header is the first non-comment record, the line chosen with "Use line N as header", or none after "No header line" (see [code-actions.md](code-actions.md)). A non-last field also owns the separator after it. Off when `enable_tooltip` is false.
