; Sticky header: the header row names an item spanning the whole table, so
; Zed's sticky scroll pins it while you scroll through the rows.
; Skipped when line 1 looks like data, meaning any cell is a plain number
; such as 2152 or -3.5, so headerless files do not pin their first row.
((document
  (header
    (_)* @_cell) @name) @item
  (#not-match? @_cell "^ *-?[0-9]+([.][0-9]+)? *$"))

; Each header cell is its own outline entry, so the outline (cmd-shift-o)
; works as "Go to column".
(header
  [(col1) (col2) (col3) (col4) (col5) (col6) (col7) (col8) (col9) (col10)] @name @item)
