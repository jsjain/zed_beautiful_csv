// RFC 4180 record parser for Beautiful CSV.
//
// Ports the quoting rules of Rainbow CSV (https://github.com/mechatroner/vscode_rainbow_csv, MIT):
// a quote inside an unquoted field, an unclosed quote, or text after a closing quote is a
// "formatting error" (upstream: "double quote chars are not consistent").
//
// MIT License, Copyright (c) 2017 Dmitry Ignatovich (Rainbow CSV).
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
// associated documentation files, to deal in the software without restriction, subject to the
// inclusion of the original copyright notice and this permission notice in all copies or
// substantial portions of the software. The software is provided "AS IS", without warranty of any kind.

'use strict';

const DIALECTS = { csv: ',', tsv: '\t', 'csv-semicolon': ';', 'csv-pipe': '|' };

function delimiterFor(languageId) {
  return DIALECTS[languageId] || ',';
}

// Length of the line break at index i (0 when there is none). \r\n, \n and \r all break lines, like LSP.
function nlLen(text, i) {
  const c = text.charCodeAt(i);
  if (c === 10) return 1;
  if (c === 13) return text.charCodeAt(i + 1) === 10 ? 2 : 1;
  return 0;
}

function isBlank(ch, delim) {
  return ch === ' ' || (ch === '\t' && delim !== '\t');
}

// Parses one record starting at `pos`. When `multiline` is false a quoted field ends at the line break.
// Returns the record plus the state to continue from.
function parseRecord(text, delim, pos, line, lineStart, multiline) {
  const n = text.length;
  const fields = [];
  const startLine = line;
  let error = false;
  let i = pos;
  for (;;) {
    const start = { line, character: i - lineStart };
    let j = i;
    while (j < n && isBlank(text[j], delim)) j++;
    let value;
    let m;
    if (text[j] === '"') {
      value = '';
      let k = j + 1;
      let closed = false;
      for (; k < n; ) {
        const c = text[k];
        if (c === '"') {
          if (text[k + 1] === '"') { value += '"'; k += 2; continue; }
          closed = true;
          k++;
          break;
        }
        const nl = nlLen(text, k);
        if (nl) {
          if (!multiline) break;
          value += text.substr(k, nl);
          k += nl;
          line++;
          lineStart = k;
          continue;
        }
        value += c;
        k++;
      }
      if (!closed) {
        if (multiline) return null; // unclosed quote reached EOF, caller retries as a single line
        error = true;
        m = k;
      } else {
        m = k;
        while (m < n && isBlank(text[m], delim)) m++;
        if (m < n && text[m] !== delim && !nlLen(text, m)) {
          error = true; // text after the closing quote
          while (m < n && text[m] !== delim && !nlLen(text, m)) m++;
        }
      }
    } else {
      m = i;
      while (m < n && text[m] !== delim && !nlLen(text, m)) m++;
      const raw = text.slice(i, m);
      if (raw.includes('"')) error = true; // quote inside an unquoted field
      value = raw.trim();
    }
    fields.push({ text: text.slice(i, m), value, start, end: { line, character: m - lineStart } });
    if (text[m] === delim && m < n) { i = m + 1; continue; }
    i = m;
    break;
  }
  const record = { comment: false, error, startLine, endLine: line, fields };
  const nl = i < n ? nlLen(text, i) : 0;
  return { record, pos: i + nl, line: nl ? line + 1 : line, lineStart: i + nl };
}

// Returns { records, eol, endsWithNewline, end }. Every record has startLine/endLine and either
// `comment: true` + `text`, or `fields` [{ text (raw), value (unquoted, trimmed), start, end }] + `error`.
function parse(text, delim, commentPrefix) {
  const n = text.length;
  const records = [];
  let pos = 0;
  let line = 0;
  let lineStart = 0;
  while (pos < n) {
    if (commentPrefix && text.startsWith(commentPrefix, pos)) {
      let e = pos;
      while (e < n && !nlLen(text, e)) e++;
      records.push({ comment: true, error: false, startLine: line, endLine: line, text: text.slice(pos, e), fields: [] });
      const nl = e < n ? nlLen(text, e) : 0;
      pos = e + nl;
      line += nl ? 1 : 0;
      lineStart = pos;
      continue;
    }
    // ponytail: an unclosed quote rescans to EOF once per bad record (O(n*k)), fine for real files.
    const r = parseRecord(text, delim, pos, line, lineStart, true) || parseRecord(text, delim, pos, line, lineStart, false);
    records.push(r.record);
    ({ pos, line, lineStart } = r);
  }
  const eol = text.includes('\r\n') ? '\r\n' : text.includes('\n') ? '\n' : text.includes('\r') ? '\r' : '\n';
  // End position of the whole document (for whole-document edits).
  let endLine = 0;
  let endLineStart = 0;
  for (let i = 0; i < n; i++) {
    const nl = nlLen(text, i);
    if (nl) { i += nl - 1; endLine++; endLineStart = i + 1; }
  }
  return {
    records,
    eol,
    endsWithNewline: n > 0 && nlLen(text, n - 1) > 0,
    end: { line: endLine, character: n - endLineStart },
  };
}

module.exports = { parse, delimiterFor, DIALECTS };
