# Beautiful CSV for Zed

Rainbow CSV for Zed. A port of [Rainbow CSV for VS Code](https://github.com/mechatroner/vscode_rainbow_csv) with every feature that Zed's extension API can express: rainbow column highlighting, column info on hover, align and shrink, CSV lint, sticky header, RBQL queries, and Markdown or Excel copy. Works with CSV, TSV, semicolon-separated and pipe-separated files.

| Feature | How to use it in Zed |
|---|---|
| Rainbow column colors (10-color cycle) | Automatic for `.csv`, `.tsv`, `.tab`, `.ssv`, `.psv` |
| Column info on hover (`Col 3: price`) | Hover a field |
| Virtual alignment (columns lined up without changing the file) | `cmd-.` > Virtual align columns / Undo virtual align (needs inlay hints, see Setup) |
| CSVLint (field count, quoting, optional trailing spaces) | Automatic, shown as diagnostics |
| Align / Shrink columns with spaces | `cmd-.` |
| Copy as Markdown table / for Excel or Sheets | `cmd-.` |
| Use line N as header | `cmd-.` |
| Highlight the current column | Move the cursor into a field |
| Sticky header row | Enable sticky scroll (see Setup) |
| Go to column | `cmd-shift-o` lists header columns |
| RBQL queries (SQL-like) | `task: spawn` > "Beautiful CSV: RBQL query" |
| Preview head / tail of big files | `task: spawn` > "Beautiful CSV: preview head/tail" |

Dialects: CSV (`,`), TSV (tab), CSV (semicolon), CSV (pipe). Switch a file's dialect with Zed's language picker, or map suffixes with `file_types`.

Not possible in Zed's extension API: column-edit multi-cursor mode, custom separators, alternating row backgrounds, status-bar info.

## Setup

Add to Zed's `settings.json`:

```json
{
  "inlay_hints": { "enabled": true },
  "sticky_scroll": { "enabled": true },
  "languages": {
    "CSV": { "soft_wrap": "none" },
    "TSV": { "soft_wrap": "none" }
  }
}
```

Uninstall other CSV extensions (for example "Rainbow CSV" or "CSV"), since they claim the same file suffixes.

Settings for the language server, with defaults, are in [docs/spec/settings.md](docs/spec/settings.md). Colors come from the theme. Override them as shown in [docs/spec/rainbow.md](docs/spec/rainbow.md).

RBQL and preview tasks need a POSIX shell and the `zed` CLI on PATH (`zed: install cli`). RBQL also needs `npx`.

## Development

Requirements: Rust via rustup with `wasm32-wasip2`, Node 18+.

```sh
cd server && npm install && npm run build && npm test
```

Point the extension at the local server in Zed's `settings.json`:

```json
"lsp": {
  "beautiful-csv": {
    "binary": {
      "path": "/path/to/node",
      "arguments": ["/path/to/zed_beautiful_csv/server/dist/server.js", "--stdio"]
    }
  }
}
```

Then run `zed: install dev extension` and pick this folder. Logs: `zed: open log`.

After editing `languages/csv/*.scm`, run `node scripts/sync-languages.js` to copy them to the other dialects. After editing `tree-sitter/common/define-grammar.js`, regenerate each grammar with `npx tree-sitter-cli@0.25 generate --abi 14 grammar.js` in its folder, commit, and update the grammar `rev` in `extension.toml`.

Docs: [docs/design.md](docs/design.md), [docs/spec/](docs/spec/README.md), [docs/release.md](docs/release.md).

## License

MIT. Parts of the server port Rainbow CSV by Dmitry Ignatovich (MIT).
