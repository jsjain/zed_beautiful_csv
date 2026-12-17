# Column tracking

Source: `server/src/features.js` (`columnHighlights`).

With the cursor in a field, Zed highlights the same column in every record (LSP document highlights). This replaces upstream's "Toggle Column Tracking". It follows the cursor, and there are no pinned columns. Capped at 20,000 records.
