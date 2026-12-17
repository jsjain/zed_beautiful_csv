# Sticky header

Source: `languages/*/outline.scm`.

The outline query makes the whole `document` one item named by its `header` row. Zed's sticky scroll pins the name line of outline items that contain the visible rows, so the header stays at the top while scrolling.

Line 1 is not pinned when it looks like data: if any of its cells is a plain number (`^ *-?[0-9]+([.][0-9]+)? *$`, for example `2152` or `-3.5`). Known limits of this check:

- A header with a purely numeric column name (for example `2024`) is not pinned.
- A headerless file whose first row has no plain numbers is still pinned.

Zed builds sticky headers from the tree-sitter outline query only, so the language server's header choices ("Use line N as header", "No header line") do not affect the sticky line.

Requires `"sticky_scroll": { "enabled": true }` in Zed settings. It is a global setting, so it also applies to other languages.
