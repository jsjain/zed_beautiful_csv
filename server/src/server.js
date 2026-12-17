'use strict';

const {
  createConnection,
  ProposedFeatures,
  TextDocuments,
  TextDocumentSyncKind,
} = require('vscode-languageserver/node');
const { TextDocument } = require('vscode-languageserver-textdocument');
const f = require('./features');
const { copy } = require('./clipboard');

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);

let settings = { ...f.DEFAULT_SETTINGS };
const headerLines = new Map(); // uri -> record start line chosen with "Use line N as header"
const cache = new Map(); // uri -> analysis for one (version, settings, header)
const timers = new Map();
const seen = new Set();
let generation = 0; // bumped on settings change so cached analyses are dropped

function analysis(doc) {
  const header = headerLines.has(doc.uri) ? headerLines.get(doc.uri) : null;
  const hit = cache.get(doc.uri);
  if (hit && hit.version === doc.version && hit.generation === generation && hit.languageId === doc.languageId && hit.headerLine === header) return hit;
  const a = f.analyze(doc.uri, doc.version, doc.getText(), doc.languageId, settings, header);
  a.generation = generation;
  a.languageId = doc.languageId;
  cache.set(doc.uri, a);
  return a;
}

function publish(doc) {
  const diagnostics = f.diagnostics(analysis(doc), settings);
  connection.sendDiagnostics({ uri: doc.uri, version: doc.version, diagnostics });
}

function schedulePublish(doc) {
  clearTimeout(timers.get(doc.uri));
  timers.set(doc.uri, setTimeout(() => { timers.delete(doc.uri); publish(doc); }, 300));
}

const notify = (type, message) => connection.sendNotification('window/showMessage', { type, message });
const refreshHints = () => connection.sendRequest('workspace/inlayHint/refresh').catch(() => {});

function applySettings(raw) {
  settings = f.normalizeSettings(settings, raw);
  generation++;
  for (const doc of documents.all()) publish(doc);
  refreshHints();
}

connection.onInitialize((params) => {
  settings = f.normalizeSettings(settings, params.initializationOptions);
  return {
    capabilities: {
      textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental },
      hoverProvider: true,
      inlayHintProvider: { resolveProvider: false },
      codeActionProvider: { codeActionKinds: ['refactor.rewrite', 'source'], resolveProvider: false },
      documentHighlightProvider: true,
      executeCommandProvider: { commands: [f.CMD.copyMarkdown, f.CMD.copyExcel, f.CMD.setHeader] },
    },
    serverInfo: { name: 'beautiful-csv' },
  };
});

connection.onDidChangeConfiguration((params) => {
  if (params && params.settings) applySettings(params.settings);
});

documents.onDidChangeContent(({ document }) => {
  if (!seen.has(document.uri)) { seen.add(document.uri); publish(document); } else schedulePublish(document);
});

documents.onDidClose(({ document }) => {
  clearTimeout(timers.get(document.uri));
  timers.delete(document.uri);
  cache.delete(document.uri);
  headerLines.delete(document.uri);
  seen.delete(document.uri);
  connection.sendDiagnostics({ uri: document.uri, diagnostics: [] });
});

connection.onHover((p) => {
  const doc = documents.get(p.textDocument.uri);
  return doc ? f.hover(analysis(doc), p.position, settings) : null;
});

connection.languages.inlayHint.on((p) => {
  const doc = documents.get(p.textDocument.uri);
  return doc ? f.inlayHints(analysis(doc), p.range, settings) : [];
});

connection.onDocumentHighlight((p) => {
  const doc = documents.get(p.textDocument.uri);
  return doc ? f.columnHighlights(analysis(doc), p.position) : [];
});

connection.onCodeAction((p) => {
  const doc = documents.get(p.textDocument.uri);
  return doc ? f.codeActions(analysis(doc), p.range, settings) : [];
});

async function copyResult(label, result) {
  if (result.error) return notify(1, result.error);
  try {
    await copy(result.text);
    notify(3, `Copied ${result.rows} rows as ${label}`);
  } catch (err) {
    notify(1, `Unable to copy: ${err.message}`);
  }
}

connection.onExecuteCommand(async (p) => {
  const [uri, a1, a2] = p.arguments || [];
  const doc = documents.get(uri);
  if (!doc) return null;
  switch (p.command) {
    case f.CMD.copyMarkdown:
      await copyResult('Markdown', f.markdown(analysis(doc), a1, a2));
      break;
    case f.CMD.copyExcel:
      await copyResult('Excel / Sheets', f.excel(analysis(doc), a1, a2));
      break;
    case f.CMD.setHeader:
      headerLines.set(uri, a1);
      cache.delete(uri);
      publish(doc);
      refreshHints();
      break;
  }
  return null;
});

documents.listen(connection);
connection.listen();
