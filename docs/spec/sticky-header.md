# Sticky header

Source: `languages/*/outline.scm`.

The outline query makes the whole `document` one item named by its `header` row. Zed's sticky scroll pins the name line of outline items that contain the visible rows, so the header stays at the top while scrolling.

Requires `"sticky_scroll": { "enabled": true }` in Zed settings. It is a global setting, so it also applies to other languages.
