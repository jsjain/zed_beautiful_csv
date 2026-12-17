# Settings

Set in Zed's `settings.json`:

```json
"lsp": {
  "beautiful-csv": {
    "settings": {
      "virtual_alignment": false,
      "virtual_alignment_char": "middot",
      "double_width_alignment": true,
      "enable_tooltip": true,
      "enable_tooltip_column_names": true,
      "enable_auto_csv_lint": true,
      "csv_lint_detect_trailing_spaces": false,
      "comment_prefix": ""
    }
  }
}
```

| Key | Default | Upstream equivalent |
|---|---|---|
| `virtual_alignment` | `false` | `virtual_alignment_mode` (`true` = "always", `false` = toggle per file with the code action) |
| `virtual_alignment_char` | `"middot"` | `virtual_alignment_char` |
| `double_width_alignment` | `true` | `double_width_alignment` |
| `enable_tooltip` | `true` | `enable_tooltip` |
| `enable_tooltip_column_names` | `true` | `enable_tooltip_column_names` |
| `enable_auto_csv_lint` | `true` | `enable_auto_csv_lint` |
| `csv_lint_detect_trailing_spaces` | `false` | `csv_lint_detect_trailing_spaces` |
| `comment_prefix` | `""` | `comment_prefix`. Only the server honours it. The grammar still colors comment lines. |

`lsp."beautiful-csv".binary` (`path`, `arguments`) replaces the downloaded server, for local development.
