// Pure feature functions for Beautiful CSV (no LSP connection in here).
//
// Ports logic from Rainbow CSV (https://github.com/mechatroner/vscode_rainbow_csv, MIT):
// ColumnStat, virtual alignment, Align/Shrink, Markdown/Excel copy, hover text and CSVLint wording.
//
// MIT License, Copyright (c) 2017 Dmitry Ignatovich (Rainbow CSV).
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
// associated documentation files, to deal in the software without restriction, subject to the
// inclusion of the original copyright notice and this permission notice in all copies or
// substantial portions of the software. The software is provided "AS IS", without warranty of any kind.

'use strict';

const { parse, delimiterFor } = require('./csv');

const DEFAULT_SETTINGS = {
  virtual_alignment: false, // initial state per document; toggled with the "Virtual align" code action
  virtual_alignment_char: 'middot',
  double_width_alignment: true,
  enable_tooltip: true,
  enable_tooltip_column_names: true,
  enable_auto_csv_lint: true,
  csv_lint_detect_trailing_spaces: false,
  comment_prefix: '',
};

const NUMBER_REGEX = /^(-?[0-9]+)(\.[0-9]+)?$/;
const MAX_LABEL_LENGTH = 25;
const MAX_DIAGNOSTICS = 5000;
const MAX_HIGHLIGHT_RECORDS = 20000; // ponytail: cap keeps one request bounded on huge files, raise if needed.

const CMD = {
  copyMarkdown: 'beautiful-csv.copyMarkdown',
  copyExcel: 'beautiful-csv.copyExcel',
  setHeader: 'beautiful-csv.setHeader',
  toggleVirtualAlign: 'beautiful-csv.toggleVirtualAlign',
  resetHeader: 'beautiful-csv.resetHeader',
  noHeader: 'beautiful-csv.noHeader',
};

// Merges raw settings (flat, or nested under "beautiful-csv") over `prev`, ignoring wrongly typed values.
function normalizeSettings(prev, raw) {
  const out = { ...prev };
  if (!raw || typeof raw !== 'object') return out;
  const src = raw['beautiful-csv'] && typeof raw['beautiful-csv'] === 'object' ? raw['beautiful-csv'] : raw;
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const v = src[key];
    if (v === undefined || typeof v !== typeof DEFAULT_SETTINGS[key]) continue;
    if (key === 'virtual_alignment_char' && v !== 'middot' && v !== 'space') continue;
    out[key] = v;
  }
  return out;
}

// ---------- display width (East-Asian wide chars count as 2) ----------

const WIDE = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff],
  [0xa000, 0xa4cf], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe30, 0xfe6f], [0xff00, 0xff60],
  [0xffe0, 0xffe6], [0x1f300, 0x1f64f], [0x1f900, 0x1f9ff], [0x20000, 0x3fffd],
];

function wcwidth(str) {
  let w = 0;
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if ((c >= 0x300 && c <= 0x36f) || (c >= 0x200b && c <= 0x200f) || (c >= 0xfe00 && c <= 0xfe0f)) continue;
    w += WIDE.some(([a, b]) => c >= a && c <= b) ? 2 : 1;
  }
  return w;
}

const isAscii = (s) => /^[\x00-\x7F]*$/.test(s);

// ---------- column statistics (port of upstream ColumnStat) ----------

class ColumnStat {
  constructor(doubleWidth) {
    this.doubleWidth = doubleWidth;
    this.canBeNumeric = true;
    this.maxTotal = 0;
    this.maxInt = 0;
    this.maxFrac = 0;
    this.onlyAscii = doubleWidth ? true : null;
    this.hasWide = doubleWidth ? false : null;
  }

  markNonNumeric() {
    this.canBeNumeric = false;
    this.maxInt = 0;
    this.maxFrac = 0;
  }

  isNumeric() { return this.maxInt > 0; }
  adjustedTotal() { return Math.max(this.maxTotal, this.maxInt + this.maxFrac); }
  adjustedInt() { return Math.max(this.maxInt, this.maxTotal - this.maxFrac); }

  update(segments, isFirstRecord) {
    if (segments.length > 1) this.markNonNumeric(); // multiline fields are never numeric
    for (const seg of segments) {
      this.maxTotal = Math.max(this.maxTotal, seg.length);
      if (this.doubleWidth) {
        this.onlyAscii = this.onlyAscii && isAscii(seg);
        const visual = this.onlyAscii ? seg.length : wcwidth(seg);
        this.hasWide = this.hasWide || visual !== seg.length;
        this.maxTotal = Math.max(this.maxTotal, visual);
      }
      if (!this.canBeNumeric) continue;
      const m = NUMBER_REGEX.exec(seg);
      if (m === null) {
        // Empty fields and the header line do not make a column non-numeric.
        if (!isFirstRecord && seg.length) this.markNonNumeric();
        continue;
      }
      this.maxInt = Math.max(this.maxInt, m[1].length);
      this.maxFrac = Math.max(this.maxFrac, m[2] === undefined ? 0 : m[2].length);
    }
  }

  // Returns [spacesBefore, spacesAfter] for one field segment.
  evaluate(field, isFirstRecord, isFirstInLine, isLastInLine, gap) {
    const visual = this.hasWide ? wcwidth(field) : field.length;
    const readabilityGap = isFirstInLine ? 0 : gap;
    if (!this.isNumeric()) {
      const delta = Math.max(this.maxTotal - visual, 0);
      return [readabilityGap, isLastInLine ? 0 : delta];
    }
    if (isFirstRecord && NUMBER_REGEX.exec(field) === null) {
      // Header of a numeric column: align by max width.
      const delta = Math.max(this.adjustedTotal() - visual, 0);
      return [readabilityGap, isLastInLine ? 0 : delta];
    }
    const dot = field.indexOf('.');
    const intLen = dot === -1 ? field.length : dot;
    const fracLen = dot === -1 ? 0 : field.length - dot; // includes the dot
    const intDelta = Math.max(this.adjustedInt() - intLen, 0);
    const fracDelta = Math.max(this.maxFrac - fracLen, 0);
    return [intDelta + readabilityGap, isLastInLine ? 0 : fracDelta];
  }
}

function updateStats(stats, fieldSegments, isFirstRecord, doubleWidth) {
  for (let i = 0; i < fieldSegments.length; i++) {
    if (stats.length <= i) stats.push(new ColumnStat(doubleWidth));
    stats[i].update(fieldSegments[i], isFirstRecord);
  }
}

// ---------- analysis (parsed document + memo) ----------

function analyze(uri, version, text, languageId, settings, headerLine) {
  const delim = delimiterFor(languageId);
  return {
    uri,
    version,
    delim,
    headerLine: headerLine == null ? null : headerLine,
    text,
    parsed: parse(text, delim, settings.comment_prefix),
    memo: {},
  };
}

const dataRecords = (a) => a.memo.data || (a.memo.data = a.parsed.records.filter((r) => !r.comment));

// headerLine value meaning "this file has no header line".
const NO_HEADER = -1;

// The header is the user's chosen record when it exists, else the first non-comment record.
// Null when the user chose "No header line" (or the file has no records).
function headerOf(a) {
  const data = dataRecords(a);
  if (a.headerLine === NO_HEADER) return null;
  if (a.headerLine != null) {
    const r = data.find((x) => x.startLine === a.headerLine);
    if (r) return r;
  }
  return data[0] || null;
}

// Binary search: index of the first record with endLine >= line.
function firstRecordFrom(records, line) {
  let lo = 0;
  let hi = records.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (records[mid].endLine < line) lo = mid + 1; else hi = mid;
  }
  return lo;
}

function recordAt(records, line) {
  const i = firstRecordFrom(records, line);
  return i < records.length && records[i].startLine <= line ? records[i] : null;
}

const cmp = (a, b) => (a.line - b.line) || (a.character - b.character);

// Field under the cursor. Like upstream, a non-last field also owns the delimiter after it,
// and when two fields touch the cursor the later one wins.
function fieldIndexAt(rec, pos, delimLen) {
  let found = -1;
  for (let i = 0; i < rec.fields.length; i++) {
    const f = rec.fields[i];
    const end = i + 1 < rec.fields.length ? { line: f.end.line, character: f.end.character + delimLen } : f.end;
    if (cmp(f.start, pos) <= 0 && cmp(pos, end) <= 0) found = i;
  }
  return found;
}

const recordRange = (rec) => ({ start: rec.fields[0].start, end: rec.fields[rec.fields.length - 1].end });

// ---------- hover ----------

function hover(a, pos, settings) {
  if (!settings.enable_tooltip) return null;
  const rec = recordAt(a.parsed.records, pos.line);
  if (!rec) return null;
  if (rec.comment) {
    return { contents: { kind: 'plaintext', value: 'Comment' }, range: { start: { line: rec.startLine, character: 0 }, end: { line: rec.endLine, character: rec.text.length } } };
  }
  const header = headerOf(a);
  const col = fieldIndexAt(rec, pos, a.delim.length);
  if (col < 0) return null;
  let value = 'Col ' + (col + 1);
  if (header && settings.enable_tooltip_column_names && col < header.fields.length) {
    const label = header.fields[col].value.trim();
    const shortLabel = label.substr(0, MAX_LABEL_LENGTH);
    value += ': ' + shortLabel + (shortLabel !== label ? '...' : '');
  }
  const f = rec.fields[col];
  return { contents: { kind: 'plaintext', value }, range: { start: f.start, end: f.end } };
}

// ---------- virtual alignment (inlay hints) ----------

const isSingleLine = (r) => !r.comment && !r.error && r.startLine === r.endLine;

// Column stats over the whole document, single-line records only, raw (untrimmed) field text.
function virtualStats(a, settings) {
  if (a.memo.vstats) return a.memo.vstats;
  const header = headerOf(a);
  const stats = [];
  for (const r of a.parsed.records) {
    if (!isSingleLine(r)) continue;
    updateStats(stats, r.fields.map((f) => [f.text]), r === header, settings.double_width_alignment);
  }
  return (a.memo.vstats = stats);
}

// Upstream VirtualAlign: no readability gap after the delimiter (gap 0). Padding goes after the field
// (before the separator), plus before the field in numeric columns (right-aligned by decimal point).
function inlayHints(a, range, settings) {
  if (!settings.virtual_alignment) return [];
  const stats = virtualStats(a, settings);
  const header = headerOf(a);
  const ch = settings.virtual_alignment_char === 'space' ? ' ' : '\u00b7';
  const hints = [];
  const records = a.parsed.records;
  for (let i = firstRecordFrom(records, range.start.line); i < records.length && records[i].startLine <= range.end.line; i++) {
    const r = records[i];
    if (!isSingleLine(r)) continue;
    const isFirst = r === header;
    for (let n = 0; n < r.fields.length && n < stats.length; n++) {
      const f = r.fields[n];
      const [before, after] = stats[n].evaluate(f.text, isFirst, n === 0, n === r.fields.length - 1, 0);
      if (before > 0) hints.push({ position: f.start, label: ch.repeat(before) });
      if (after > 0) hints.push({ position: f.end, label: ch.repeat(after) });
    }
  }
  return hints;
}

// ---------- diagnostics (CSVLint) ----------

function diagnostics(a, settings) {
  if (!settings.enable_auto_csv_lint) return [];
  const out = [];
  const data = dataRecords(a);
  const header = headerOf(a) || data[0] || null; // reference record for field counts
  const headerNum = header ? data.indexOf(header) + 1 : 0;
  for (let n = 0; n < data.length && out.length < MAX_DIAGNOSTICS; n++) {
    const r = data[n];
    if (r.error) {
      out.push({
        range: recordRange(r),
        severity: 1,
        source: 'beautiful-csv',
        message: `Line ${r.startLine + 1} has formatting error: double quote chars are not consistent`,
      });
    } else if (header && r !== header && r.fields.length !== header.fields.length) {
      out.push({
        range: recordRange(r),
        severity: 2,
        source: 'beautiful-csv',
        message: `Number of fields is not consistent: record ${n + 1} has ${r.fields.length} fields, and record ${headerNum} has ${header.fields.length} fields`,
      });
    }
    if (settings.csv_lint_detect_trailing_spaces) {
      for (const f of r.fields) {
        if (f.text !== f.text.trim()) {
          out.push({
            range: { start: f.start, end: f.end },
            severity: 2,
            source: 'beautiful-csv',
            message: `Leading/Trailing spaces detected: e.g. at line ${f.start.line + 1}. Run "Shrink" command to remove them`,
          });
        }
      }
    }
  }
  return out;
}

// ---------- Align / Shrink ----------

const splitLines = (s) => s.split(/\r\n|\r|\n/);

function firstError(a) {
  const r = a.parsed.records.find((x) => x.error);
  return r ? r.startLine : null;
}

function finish(a, lines) {
  return lines.join(a.parsed.eol) + (a.parsed.endsWithNewline ? a.parsed.eol : '');
}

// Returns { text } or { errorLine }.
function alignText(a, settings) {
  const bad = firstError(a);
  if (bad !== null) return { errorLine: bad };
  if (a.memo.align) return a.memo.align;
  const data = dataRecords(a);
  const trimmed = (r) => r.fields.map((f) => splitLines(f.text).map((s) => s.trim()));
  const stats = [];
  data.forEach((r, i) => updateStats(stats, trimmed(r), i === 0, settings.double_width_alignment));
  const delimLen = a.delim.length;
  const offsets = [];
  stats.forEach((s, i) => offsets.push(i === 0 ? 0 : offsets[i - 1] + stats[i - 1].adjustedTotal() + delimLen + 1));
  const lines = [];
  let isFirst = true;
  for (const r of a.parsed.records) {
    if (r.comment) { lines.push(r.text); continue; }
    let cells = [];
    const segs = trimmed(r);
    for (let fnum = 0; fnum < segs.length && fnum < stats.length; fnum++) {
      const isLastField = fnum + 1 === segs.length;
      for (let i = 0; i < segs[fnum].length; i++) {
        const isSeg = i > 0;
        if (isSeg) { lines.push(cells.join(a.delim)); cells = []; }
        const isLastInLine = isLastField || i + 1 < segs[fnum].length;
        let [before, after] = stats[fnum].evaluate(segs[fnum][i], isFirst, fnum === 0 || isSeg, isLastInLine, 1);
        if (isSeg) before += offsets[fnum];
        cells.push(' '.repeat(before) + segs[fnum][i] + ' '.repeat(after));
      }
    }
    isFirst = false;
    lines.push(cells.join(a.delim));
  }
  return (a.memo.align = { text: finish(a, lines) });
}

// Returns { text, changed } or { errorLine }.
function shrinkText(a) {
  const bad = firstError(a);
  if (bad !== null) return { errorLine: bad };
  if (a.memo.shrink) return a.memo.shrink;
  const lines = [];
  let changed = false;
  for (const r of a.parsed.records) {
    if (r.comment) { lines.push(r.text); continue; }
    let cells = [];
    for (const f of r.fields) {
      splitLines(f.text).forEach((part, i) => {
        if (i > 0) { lines.push(cells.join(a.delim)); cells = []; }
        const t = part.trim();
        if (t.length !== part.length) changed = true;
        cells.push(t);
      });
    }
    lines.push(cells.join(a.delim));
  }
  return (a.memo.shrink = { text: finish(a, lines), changed });
}

// ---------- Markdown / Excel copy ----------

function selectRecords(a, startLine, endLine) {
  const data = dataRecords(a);
  if (startLine == null) return data;
  return data.filter((r) => r.endLine >= startLine && r.startLine <= endLine);
}

function checkCopyable(records) {
  const bad = records.find((r) => r.error);
  if (bad) return `Unable to copy - found formatting error at line ${bad.startLine + 1}.`;
  if (records.some((r) => r.startLine !== r.endLine)) return 'Unable to copy fragment with multiline fields';
  return null;
}

// Fields are copied as they appear in the file (quotes included), like upstream.
function markdown(a, startLine, endLine) {
  const records = selectRecords(a, startLine, endLine);
  const err = checkCopyable(records);
  if (err) return { error: err };
  const rows = records.map((r) => r.fields.map((f) => f.text.replaceAll('|', '\\|')));
  if (rows.some((r) => r.length !== rows[0].length)) return { error: 'Unable to copy fragment with variable number of fields in records' };
  if (rows.length < 2) return { error: 'Unable to copy fragment as a markdown table - must have at least 2 records: header and a data row' };
  const widths = [];
  for (const row of rows) row.forEach((c, i) => { widths[i] = Math.max(widths[i] || 0, c.length); });
  const lines = rows.map((row) => '| ' + row.map((c, i) => c + ' '.repeat(Math.max(0, widths[i] - c.length))).join(' | ') + ' |');
  lines.splice(1, 0, '| ' + widths.map((w) => '-'.repeat(w)).join(' | ') + ' |');
  return { text: lines.join('\n'), rows: rows.length };
}

function excel(a, startLine, endLine) {
  const records = selectRecords(a, startLine, endLine);
  const err = checkCopyable(records);
  if (err) return { error: err };
  if (!records.length) return { error: 'Nothing to copy' };
  if (records.some((r) => r.fields.some((f) => f.text.includes('\t')))) {
    return { error: 'Unable to copy fragment containing tabs inside some of the fields because it will interfere with the resulting table structure' };
  }
  return { text: records.map((r) => r.fields.map((f) => f.text).join('\t')).join('\n'), rows: records.length };
}

// ---------- document highlight ----------

function columnHighlights(a, pos) {
  const rec = recordAt(a.parsed.records, pos.line);
  if (!rec || rec.comment) return [];
  const col = fieldIndexAt(rec, pos, a.delim.length);
  if (col < 0) return [];
  const out = [];
  let seen = 0;
  for (const r of a.parsed.records) {
    if (r.comment) continue;
    if (++seen > MAX_HIGHLIGHT_RECORDS) break;
    const f = r.fields[col];
    if (f) out.push({ range: { start: f.start, end: f.end }, kind: 1 });
  }
  return out;
}

// ---------- code actions ----------

// Edits that turn oldText into newText when they differ only in spaces (Align, Shrink): one
// insertion or deletion per run of spaces, so the editor keeps the cursor where it was.
// Falls back to replacing the whole document if the texts differ in anything else.
function spaceEdits(oldText, newText, docEnd) {
  const whole = [{ range: { start: { line: 0, character: 0 }, end: docEnd }, newText }];
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  if (oldLines.length !== newLines.length) return whole;
  const edits = [];
  for (let line = 0; line < oldLines.length; line++) {
    const o = oldLines[line];
    const n = newLines[line];
    if (o === n) continue;
    let i = 0;
    let j = 0;
    while (i < o.length || j < n.length) {
      if (i < o.length && j < n.length && o[i] === n[j]) { i++; j++; continue; }
      if (j < n.length && n[j] === ' ' && !(i < o.length && o[i] === ' ')) {
        const from = j;
        while (j < n.length && n[j] === ' ' && !(i < o.length && o[i] === ' ')) j++;
        edits.push({ range: { start: { line, character: i }, end: { line, character: i } }, newText: n.slice(from, j) });
        continue;
      }
      if (i < o.length && (o[i] === ' ' || o[i] === '\t')) {
        const from = i;
        while (i < o.length && (o[i] === ' ' || o[i] === '\t') && !(j < n.length && n[j] === o[i])) i++;
        if (i === from) return whole;
        edits.push({ range: { start: { line, character: from }, end: { line, character: i } }, newText: '' });
        continue;
      }
      return whole;
    }
  }
  return edits;
}

function codeActions(a, range, settings) {
  const toggle = settings.virtual_alignment ? 'Undo virtual align' : 'Virtual align columns';
  const actions = [{ title: toggle, kind: 'source', command: { title: toggle, command: CMD.toggleVirtualAlign, arguments: [a.uri] } }];
  const edit = (text) => ({ changes: { [a.uri]: spaceEdits(a.text, text, a.parsed.end) } });
  const align = alignText(a, settings);
  if (align.text !== undefined) {
    actions.push({ title: 'Align columns with spaces', kind: 'refactor.rewrite', edit: edit(align.text) });
  }
  const shrink = shrinkText(a);
  if (shrink.text !== undefined) {
    actions.push({
      title: 'Shrink columns (trim spaces)',
      kind: 'refactor.rewrite',
      edit: shrink.changed ? edit(shrink.text) : { changes: { [a.uri]: [] } },
    });
  }
  // A non-empty range copies only the records it covers. A range ending at column 0 of a later line
  // does not include that line (editors select whole lines that way).
  const empty = cmp(range.start, range.end) === 0;
  let rangeArgs = [];
  if (!empty) {
    const end = range.end.character === 0 && range.end.line > range.start.line ? range.end.line - 1 : range.end.line;
    rangeArgs = [range.start.line, end];
  }
  actions.push({ title: 'Copy table as Markdown', kind: 'source', command: { title: 'Copy table as Markdown', command: CMD.copyMarkdown, arguments: [a.uri, ...rangeArgs] } });
  actions.push({ title: 'Copy for Excel / Sheets', kind: 'source', command: { title: 'Copy for Excel / Sheets', command: CMD.copyExcel, arguments: [a.uri, ...rangeArgs] } });
  const rec = recordAt(a.parsed.records, range.start.line);
  const header = headerOf(a);
  const first = dataRecords(a)[0];
  const add = (title, command, args) => actions.push({ title, kind: 'source', command: { title, command, arguments: [a.uri, ...args] } });
  // The first line is the default header, so choosing it is the reset action below.
  if (rec && !rec.comment && rec !== header && rec !== first) add(`Use line ${rec.startLine + 1} as header`, CMD.setHeader, [rec.startLine]);
  if (a.headerLine != null) add(`Use line ${first ? first.startLine + 1 : 1} as header (default)`, CMD.resetHeader, []);
  if (a.headerLine !== NO_HEADER) add('No header line', CMD.noHeader, []);
  return actions;
}

module.exports = {
  DEFAULT_SETTINGS,
  spaceEdits,
  CMD,
  normalizeSettings,
  wcwidth,
  analyze,
  headerOf,
  NO_HEADER,
  hover,
  inlayHints,
  diagnostics,
  alignText,
  shrinkText,
  markdown,
  excel,
  columnHighlights,
  codeActions,
};
