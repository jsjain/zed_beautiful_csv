// Writes config.toml and tasks.json for every dialect and copies the shared
// queries from languages/csv. Run after editing languages/csv/*.scm:
//   node scripts/sync-languages.js
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "languages");
const dialects = [
  { name: "CSV", dir: "csv", grammar: "beautiful_csv", suffixes: ["csv"], delim: ",", ext: "csv" },
  { name: "TSV", dir: "tsv", grammar: "beautiful_tsv", suffixes: ["tsv", "tab"], delim: "TAB", ext: "tsv", hardTabs: true },
  { name: "CSV (semicolon)", dir: "csv-semicolon", grammar: "beautiful_csv_semicolon", suffixes: ["ssv"], delim: ";", ext: "ssv" },
  { name: "CSV (pipe)", dir: "csv-pipe", grammar: "beautiful_csv_pipe", suffixes: ["psv"], delim: "|", ext: "psv" },
];

// ponytail: tasks use POSIX shell (mkdir, head, tail) and the `zed` CLI, so they do not run on Windows.
const tasks = ({ delim, ext }) => {
  const out = (kind) => `"/tmp/beautiful-csv/$ZED_STEM.${kind}.${ext}"`;
  const open = (kind) => `mkdir -p /tmp/beautiful-csv && %s > ${out(kind)} && zed ${out(kind)}`;
  return [
    {
      label: "Beautiful CSV: RBQL query",
      command: `mkdir -p /tmp/beautiful-csv && npx --yes -p rbql@0.30.0 rbql-js --input "$ZED_FILE" --delim '${delim}' --policy quoted_rfc --output ${out("rbql")} && zed ${out("rbql")}`,
      reveal: "always",
      hide: "on_success",
    },
    {
      label: "Beautiful CSV: preview head (first 1000 lines)",
      command: open("head").replace("%s", 'head -n 1000 "$ZED_FILE"'),
      hide: "on_success",
    },
    {
      label: "Beautiful CSV: preview tail (header + last 1000 lines)",
      command: open("tail").replace("%s", '{ head -n 1 "$ZED_FILE"; tail -n 1000 "$ZED_FILE"; }'),
      hide: "on_success",
    },
  ];
};

for (const d of dialects) {
  const dir = path.join(root, d.dir);
  fs.mkdirSync(dir, { recursive: true });
  const toml = [
    `name = ${JSON.stringify(d.name)}`,
    `grammar = ${JSON.stringify(d.grammar)}`,
    `path_suffixes = ${JSON.stringify(d.suffixes)}`,
    ...(d.hardTabs ? ["hard_tabs = true"] : []),
  ];
  fs.writeFileSync(path.join(dir, "config.toml"), toml.join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "tasks.json"), JSON.stringify(tasks(d), null, 2) + "\n");
  if (d.dir !== "csv") {
    for (const q of ["highlights.scm", "outline.scm"]) {
      fs.copyFileSync(path.join(root, "csv", q), path.join(dir, q));
    }
  }
}
