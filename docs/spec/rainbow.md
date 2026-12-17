# Rainbow columns

Source: `tree-sitter/common/define-grammar.js`, `languages/*/highlights.scm`.

- Each field is a `colN` node, where N is its column position modulo 10 (column 11 is `col1` again). Upstream also cycles 10 colors.
- Column 1 keeps the default text color, like upstream.
- Separators are `@punctuation.delimiter`.
- Double-quoted fields may contain the separator, `""` and newlines, and may be surrounded by spaces (as written by Align). A quoted field spanning lines keeps its column color on every line.

| Node | Capture |
|---|---|
| col1 | `@variable` |
| col2 | `@keyword` |
| col3 | `@string` |
| col4 | `@number` |
| col5 | `@function` |
| col6 | `@type` |
| col7 | `@property` |
| col8 | `@constant` |
| col9 | `@tag` |
| col10 | `@comment` |

Actual colors come from the theme. To change them, override the captures in Zed settings:

```json
"experimental.theme_overrides": {
  "syntax": {
    "keyword": { "color": "#e06c75" }
  }
}
```

This also changes the capture in other languages.
