'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parse } = require('../src/csv');
const f = require('../src/features');
const { tools } = require('../src/clipboard');

const S = { ...f.DEFAULT_SETTINGS, virtual_alignment: true }; // virtual alignment is off by default; most tests need it on
const mk = (text, settings = {}, lang = 'csv', headerLine = null) =>
  f.analyze('file:///t.csv', 1, text, lang, { ...S, ...settings }, headerLine);
const ALL = { start: { line: 0, character: 0 }, end: { line: 1000, character: 0 } };
const P = (line, character) => ({ line, character });

test('parser: quoted separator, escaped quote, positions', () => {
  const { records } = parse('a,"b,c","d""e"\n', ',', '');
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].fields.map((x) => x.value), ['a', 'b,c', 'd"e']);
  assert.deepEqual(records[0].fields[1].start, P(0, 2));
  assert.deepEqual(records[0].fields[1].end, P(0, 7));
  assert.equal(records[0].error, false);
});

test('parser: multiline field spans lines', () => {
  const { records } = parse('a,"x\ny"\nc,d\n', ',', '');
  assert.equal(records.length, 2);
  assert.equal(records[0].startLine, 0);
  assert.equal(records[0].endLine, 1);
  assert.equal(records[0].fields[1].value, 'x\ny');
  assert.deepEqual(records[0].fields[1].end, P(1, 2));
  assert.equal(records[1].startLine, 2);
});

test('parser: CRLF', () => {
  const p = parse('a,b\r\n1,2\r\n', ',', '');
  assert.equal(p.records.length, 2);
  assert.equal(p.eol, '\r\n');
  assert.deepEqual(p.records[1].fields[1].end, P(1, 3));
  assert.equal(p.endsWithNewline, true);
});

test('parser: comment lines are comment records', () => {
  const { records } = parse('# note\na,b\n#x\n1,2', ',', '#');
  assert.deepEqual(records.map((r) => r.comment), [true, false, true, false]);
  assert.equal(records[0].text, '# note');
  assert.equal(records[3].startLine, 3);
});

test('parser: unclosed quote is an error and does not swallow later lines', () => {
  const { records } = parse('a,"b\nc,d\n', ',', '');
  // the quote runs to EOF in RFC terms, so the parser falls back to a single-line error record
  assert.equal(records[0].error, true);
  assert.equal(records[0].endLine, 0);
  assert.equal(records.length, 2);
  assert.equal(records[1].error, false);
});

test('parser: text after closing quote and stray quote are errors', () => {
  assert.equal(parse('"a"b,c\n', ',', '').records[0].error, true);
  assert.equal(parse('a"b,c\n', ',', '').records[0].error, true);
});

test('hover: column number and header name', () => {
  const a = mk('id,name\n1,Alice\n');
  assert.equal(f.hover(a, P(1, 3), S).contents.value, 'Col 2: name');
  assert.equal(f.hover(a, P(1, 0), S).contents.value, 'Col 1: id');
  assert.equal(f.hover(mk('id,name\n1,Alice\n', { enable_tooltip_column_names: false }), P(1, 3), { ...S, enable_tooltip_column_names: false }).contents.value, 'Col 2');
  assert.equal(f.hover(a, P(1, 3), { ...S, enable_tooltip: false }), null);
});

test('hover: long header names are truncated, comments reported', () => {
  const a = mk('#c\n' + 'x'.repeat(30) + ',b\n1,2\n', { comment_prefix: '#' });
  assert.equal(f.hover(a, P(2, 0), { ...S, comment_prefix: '#' }).contents.value, 'Col 1: ' + 'x'.repeat(25) + '...');
  assert.equal(f.hover(a, P(0, 1), S).contents.value, 'Comment');
});

test('inlay hints: padding for a 3-row file', () => {
  const a = mk('id,name,score\n1,Alice,9.5\n22,Bob,10\n');
  const hints = f.inlayHints(a, ALL, S).map((h) => [h.position.line, h.position.character, h.label]);
  assert.deepEqual(hints, [
    [0, 7, '\u00b7'],
    [1, 0, '\u00b7'],
    [1, 8, '\u00b7\u00b7'],
    [2, 6, '\u00b7\u00b7'],
    [2, 7, '\u00b7'],
  ]);
});

test('inlay hints: space char, range filter, disabled, multiline skipped', () => {
  const text = 'id,name\n1,Alice\n2,"x\ny"\n3,Bob\n';
  const a = mk(text);
  const spaces = f.inlayHints(a, ALL, { ...S, virtual_alignment_char: 'space' });
  assert.ok(spaces.every((h) => /^ +$/.test(h.label)));
  const only = f.inlayHints(a, { start: P(4, 0), end: P(4, 5) }, S);
  assert.ok(only.length > 0 && only.every((h) => h.position.line === 4));
  assert.deepEqual(f.inlayHints(a, ALL, { ...S, virtual_alignment: false }), []);
  assert.ok(f.inlayHints(a, ALL, S).every((h) => h.position.line !== 2 && h.position.line !== 3));
});

test('CJK width counts as 2', () => {
  assert.equal(f.wcwidth('abc'), 3);
  assert.equal(f.wcwidth('\u4e2d\u6587'), 4);
  const a = mk('k,v\n\u4e2d\u6587,x\nabcd,y\n');
  const h = f.inlayHints(a, ALL, S);
  // both first-column fields are 4 columns wide, so no padding after them
  assert.equal(h.filter((x) => x.position.line > 0).length, 0);
  const off = f.inlayHints(mk('k,v\n\u4e2d\u6587,x\nabcd,y\n', { double_width_alignment: false }), ALL, { ...S, double_width_alignment: false });
  const rows = off.filter((x) => x.position.line > 0);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, '\u00b7\u00b7');
});

test('lint: field count and quoting', () => {
  const a = mk('a,b,c\n1,2\n"x,y\n4,5,6\n');
  const d = f.diagnostics(a, S);
  assert.equal(d.length, 2);
  assert.equal(d[0].severity, 2);
  assert.equal(d[0].message, 'Number of fields is not consistent: record 2 has 2 fields, and record 1 has 3 fields');
  assert.equal(d[1].severity, 1);
  assert.equal(d[1].message, 'Line 3 has formatting error: double quote chars are not consistent');
  assert.deepEqual(f.diagnostics(a, { ...S, enable_auto_csv_lint: false }), []);
});

test('lint: trailing spaces only when enabled', () => {
  const a = mk('a,b\n1, 2\n');
  assert.equal(f.diagnostics(a, S).length, 0);
  const d = f.diagnostics(a, { ...S, csv_lint_detect_trailing_spaces: true });
  assert.equal(d.length, 1);
  assert.equal(d[0].severity, 2);
  assert.match(d[0].message, /^Leading\/Trailing spaces detected: e\.g\. at line 2/);
});

test('lint: user header changes the reference field count', () => {
  const a = mk('x\na,b\n1,2\n', {}, 'csv', 1);
  assert.equal(f.diagnostics(a, S).length, 1); // line 1 has 1 field vs header's 2
});

test('align then shrink returns the original', () => {
  const orig = 'id,name,score\n1,Alice,9.5\n22,Bob,10\n';
  const aligned = f.alignText(mk(orig), S).text;
  assert.notEqual(aligned, orig);
  assert.equal(aligned, 'id, name , score\n 1, Alice,   9.5\n22, Bob  ,  10\n');
  const shrunk = f.shrinkText(mk(aligned));
  assert.equal(shrunk.text, orig);
  assert.equal(shrunk.changed, true);
  assert.equal(f.shrinkText(mk(orig)).changed, false);
});

test('align/shrink keep comments, CRLF and refuse broken quotes', () => {
  const orig = '# c\r\na,bb\r\ncc,d\r\n';
  const a = mk(orig, { comment_prefix: '#' });
  const aligned = f.alignText(a, S).text;
  assert.ok(aligned.startsWith('# c\r\n'));
  assert.equal(f.shrinkText(mk(aligned, { comment_prefix: '#' })).text, orig);
  assert.equal(f.alignText(mk('a,"b\n'), S).errorLine, 0);
});

test('markdown output', () => {
  const m = f.markdown(mk('name,note\nAl,a|b\nBobby,x\n'));
  assert.equal(m.text, '| name  | note |\n| ----- | ---- |\n| Al    | a\\|b |\n| Bobby | x    |');
  assert.equal(m.rows, 3);
  assert.equal(f.markdown(mk('a,b\n1,2\n3\n')).error, 'Unable to copy fragment with variable number of fields in records');
  assert.match(f.markdown(mk('a,b\n')).error, /must have at least 2 records/);
  assert.equal(f.markdown(mk('h1,h2\n1,2\n3,4\n5,6\n'), 1, 2).rows, 2);
});

test('excel output', () => {
  const e = f.excel(mk('a,b\n1,"x,y"\n'));
  assert.equal(e.text, 'a\tb\n1\t"x,y"');
  assert.equal(e.rows, 2);
  assert.match(f.excel(mk('a,b\n1,"x\ty"\n')).error, /containing tabs/);
  assert.equal(f.excel(mk('a,b\n1,2\n3,4\n'), 2, 2).text, '3\t4');
});

test('column highlights cover the column, skipping comments', () => {
  const a = mk('a,b\n#c\n1,2\n3,4\n', { comment_prefix: '#' });
  const h = f.columnHighlights(a, P(2, 2));
  assert.deepEqual(h.map((x) => x.range.start.line), [0, 2, 3]);
  assert.ok(h.every((x) => x.kind === 1 && x.range.start.character === 2));
});

test('code actions and settings', () => {
  const a = mk('a,b\n1,2\n');
  const titles = f.codeActions(a, { start: P(1, 0), end: P(1, 0) }, S).map((x) => x.title);
  assert.deepEqual(titles, ['Undo virtual align', 'Align columns with spaces', 'Shrink columns (trim spaces)', 'Copy table as Markdown', 'Copy for Excel / Sheets', 'Use line 2 as header', 'No header line']);
  assert.equal(f.codeActions(a, { start: P(1, 0), end: P(1, 0) }, f.DEFAULT_SETTINGS)[0].title, 'Virtual align columns');
  const sel = f.codeActions(a, { start: P(0, 0), end: P(1, 3) }, S).find((x) => x.title.startsWith('Copy table'));
  assert.deepEqual(sel.command.arguments, ['file:///t.csv', 0, 1]);
  const nested = f.normalizeSettings(S, { 'beautiful-csv': { virtual_alignment: false, comment_prefix: '#', virtual_alignment_char: 'bogus' } });
  assert.equal(nested.virtual_alignment, false);
  assert.equal(nested.comment_prefix, '#');
  assert.equal(nested.virtual_alignment_char, 'middot');
});

test('clipboard tool selection', () => {
  assert.equal(tools('darwin', {})[0].cmd, 'pbcopy');
  assert.equal(tools('win32', {})[0].cmd, 'powershell');
  assert.deepEqual(tools('linux', { WAYLAND_DISPLAY: 'w' }).map((t) => t.cmd), ['wl-copy']);
  assert.deepEqual(tools('linux', {}).map((t) => t.cmd), ['xclip', 'xsel']);
});

test('align/shrink edit only spaces, so the cursor stays put', () => {
  const apply = (text, edits) => {
    const lines = text.split('\n');
    for (const e of [...edits].reverse()) {
      const l = lines[e.range.start.line];
      lines[e.range.start.line] = l.slice(0, e.range.start.character) + e.newText + l.slice(e.range.end.character);
    }
    return lines.join('\n');
  };
  for (const src of ['id,name,price\n1,Apple,3.5\n22,"Pear, big",10\n', 'a,b\r\nlong value,x\r\n', 'k\tv\nabc\t"x"\n']) {
    const lang = src.includes('\t') ? 'tsv' : 'csv';
    const a = mk(src, {}, lang);
    const [align, shrink] = f.codeActions(a, { start: P(0, 0), end: P(0, 0) }, S).filter((x) => x.edit);
    const aligned = apply(src, align.edit.changes['file:///t.csv']);
    assert.ok(align.edit.changes['file:///t.csv'].every((e) => e.range.start.line === e.range.end.line && /^ *$/.test(e.newText)));
    assert.notEqual(aligned, src);
    const back = mk(aligned, {}, lang);
    const shrunk = f.codeActions(back, { start: P(0, 0), end: P(0, 0) }, S).filter((x) => x.edit)[1];
    assert.equal(apply(aligned, shrunk.edit.changes['file:///t.csv']), src);
  }
  // Non-space differences fall back to one whole-document edit.
  assert.equal(f.spaceEdits('a,b', 'a;b', { line: 0, character: 3 }).length, 1);
  assert.equal(f.spaceEdits('a,b', 'a;b', { line: 0, character: 3 })[0].newText, 'a;b');
});

test('header choice: another line, the default first line, or none', () => {
  const titles = (a, line) => f.codeActions(a, { start: P(line, 0), end: P(line, 0) }, S).map((x) => x.title).filter((t) => /header/i.test(t));
  const text = 'a,b\n1,2\nx,y,z\n';
  // Default: first line is the header.
  assert.deepEqual(titles(mk(text), 0), ['No header line']);
  assert.deepEqual(titles(mk(text), 1), ['Use line 2 as header', 'No header line']);
  // Line 3 chosen: can go back to line 1 or drop the header.
  const set = mk(text, {}, 'csv', 2);
  assert.deepEqual(titles(set, 2), ['Use line 1 as header (default)', 'No header line']);
  assert.equal(f.hover(set, P(1, 0), S).contents.value, 'Col 1: x');
  // No header: hover has no names, lint compares with the first record, all choices offered.
  const none = mk(text, {}, 'csv', f.NO_HEADER);
  assert.deepEqual(titles(none, 1), ['Use line 2 as header', 'Use line 1 as header (default)']);
  assert.equal(f.hover(none, P(1, 0), S).contents.value, 'Col 1');
  assert.equal(f.diagnostics(none, S).length, 1);
});
