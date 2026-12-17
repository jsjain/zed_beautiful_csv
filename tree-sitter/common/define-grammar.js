// Tree-sitter grammar shared by all Beautiful CSV dialects.
// Fields are aliased by position modulo 10 (col1..col10) so highlights.scm can
// give each column its own color. The first record is the `header` node.

const COLORS = 10;

module.exports = function defineGrammar(name, sep) {
  const esc = sep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rules = {
    document: ($) =>
      seq(optional($.header), repeat(seq($._newline, optional($.row)))),

    header: ($) => $._record,
    row: ($) => $._record,

    // A record never matches the empty string: it starts with a field or a separator.
    _record: ($) => $._c1,

    separator: (_) => sep,
    _newline: (_) => /\r?\n/,

    field: (_) =>
      token(
        choice(
          new RegExp(`[^${esc}\\r\\n"][^${esc}\\r\\n]*`),
          // Spaces may surround a quoted field, as in files written by "Align".
          / *"([^"]|"")*" */,
        ),
      ),
  };

  // _cN: column N (a field, or empty when the record goes straight to a
  // separator), then the rest of the record. Column 10 wraps back to column 1.
  // Every _cN consumes at least one token, so none matches the empty string.
  for (let col = 1; col <= COLORS; col++) {
    const next = (col % COLORS) + 1;
    rules[`_c${col}`] = ($) => {
      const rest = seq($.separator, optional($[`_c${next}`]));
      return choice(seq(alias($.field, $[`col${col}`]), optional(rest)), rest);
    };
  }

  return grammar({ name, extras: () => [], rules });
};
