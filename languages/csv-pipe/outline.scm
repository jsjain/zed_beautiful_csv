; The header row names an item spanning the whole table, so Zed's sticky
; scroll can pin it while you scroll through the rows.
(document
  (header) @name) @item

; Each header cell is its own outline entry, so the outline (cmd-shift-o)
; works as "Go to column".
(header
  [(col1) (col2) (col3) (col4) (col5) (col6) (col7) (col8) (col9) (col10)] @name @item)
