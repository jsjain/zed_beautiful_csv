'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { spawn, execSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');

class Client {
  constructor() {
    this.proc = spawn(process.execPath, [path.join(root, 'dist', 'server.js'), '--stdio']);
    this.buf = Buffer.alloc(0);
    this.id = 0;
    this.pending = new Map();
    this.waiters = [];
    this.notes = [];
    this.proc.stdout.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this.drain(); });
  }

  drain() {
    for (;;) {
      const sep = this.buf.indexOf('\r\n\r\n');
      if (sep < 0) return;
      const len = Number(/Content-Length: (\d+)/i.exec(this.buf.slice(0, sep).toString())[1]);
      if (this.buf.length < sep + 4 + len) return;
      const msg = JSON.parse(this.buf.slice(sep + 4, sep + 4 + len).toString());
      this.buf = this.buf.slice(sep + 4 + len);
      if (msg.id !== undefined && msg.method === undefined) {
        this.pending.get(msg.id)(msg);
      } else if (msg.id !== undefined) {
        this.send({ id: msg.id, result: null }); // reply to server requests (e.g. inlayHint/refresh)
        this.notes.push(msg);
      } else {
        this.notes.push(msg);
      }
      this.waiters = this.waiters.filter((w) => !w());
    }
  }

  send(msg) {
    const body = JSON.stringify({ jsonrpc: '2.0', ...msg });
    this.proc.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  }

  request(method, params) {
    const id = ++this.id;
    return new Promise((resolve) => { this.pending.set(id, resolve); this.send({ id, method, params }); });
  }

  notify(method, params) { this.send({ method, params }); }

  waitFor(method, pred = () => true) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout waiting for ' + method)), 5000);
      const check = () => {
        const n = this.notes.find((m) => m.method === method && pred(m.params));
        if (!n) return false;
        clearTimeout(timer);
        resolve(n.params);
        return true;
      };
      if (!check()) this.waiters.push(check);
    });
  }
}

test('server over stdio', async (t) => {
  execSync('npm run build', { cwd: root, stdio: 'ignore' });
  const c = new Client();
  t.after(() => c.proc.kill());
  const uri = 'file:///tmp/smoke.csv';

  const init = (await c.request('initialize', { processId: null, rootUri: null, capabilities: {}, initializationOptions: { csv_lint_detect_trailing_spaces: false } })).result;
  const caps = init.capabilities;
  assert.equal(caps.hoverProvider, true);
  assert.ok(caps.inlayHintProvider);
  assert.ok(caps.codeActionProvider);
  assert.equal(caps.documentHighlightProvider, true);
  assert.deepEqual(caps.executeCommandProvider.commands, ['beautiful-csv.copyMarkdown', 'beautiful-csv.copyExcel', 'beautiful-csv.setHeader', 'beautiful-csv.toggleVirtualAlign', 'beautiful-csv.resetHeader', 'beautiful-csv.noHeader']);
  c.notify('initialized', {});

  c.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'csv', version: 1, text: 'id,name\n1,Alice\n22,Bob,x\n' } });
  const diag = await c.waitFor('textDocument/publishDiagnostics', (p) => p.uri === uri);
  assert.equal(diag.diagnostics.length, 1);
  assert.match(diag.diagnostics[0].message, /^Number of fields is not consistent/);

  const hover = (await c.request('textDocument/hover', { textDocument: { uri }, position: { line: 1, character: 3 } })).result;
  assert.equal(hover.contents.value, 'Col 2: name');

  const hintReq = () => c.request('textDocument/inlayHint', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 3, character: 0 } } });
  assert.deepEqual((await hintReq()).result, [], 'virtual alignment is off by default');

  const actionTitles = async () => (await c.request('textDocument/codeAction', { textDocument: { uri }, range: { start: { line: 1, character: 0 }, end: { line: 1, character: 0 } }, context: { diagnostics: [] } })).result.map((a) => a.title);
  assert.deepEqual(await actionTitles(), ['Virtual align columns', 'Align columns with spaces', 'Shrink columns (trim spaces)', 'Copy table as Markdown', 'Copy for Excel / Sheets', 'Use line 2 as header', 'No header line']);

  // Toggle on: the server asks Zed to refresh hints, and hints appear.
  await c.request('workspace/executeCommand', { command: 'beautiful-csv.toggleVirtualAlign', arguments: [uri] });
  await c.waitFor('workspace/inlayHint/refresh');
  const hints = (await hintReq()).result;
  assert.ok(hints.length > 0);
  assert.equal(hints[0].label, '\u00b7');
  assert.equal((await actionTitles())[0], 'Undo virtual align');

  const hl = (await c.request('textDocument/documentHighlight', { textDocument: { uri }, position: { line: 1, character: 0 } })).result;
  assert.equal(hl.length, 3);

  // Settings change: virtual alignment off -> no hints, and the server asks for a refresh.
  c.notify('workspace/didChangeConfiguration', { settings: { 'beautiful-csv': { virtual_alignment: false } } });
  await c.waitFor('workspace/inlayHint/refresh');
  const none = (await c.request('textDocument/inlayHint', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 3, character: 0 } } })).result;
  assert.deepEqual(none, []);

  // Set header: line 3 (3 fields) becomes the header, so lines 1 and 2 (2 fields) now both warn.
  await c.request('workspace/executeCommand', { command: 'beautiful-csv.setHeader', arguments: [uri, 2] });
  const diag2 = await c.waitFor('textDocument/publishDiagnostics', (p) => p.uri === uri && p.diagnostics.length === 2);
  assert.equal(diag2.diagnostics.length, 2);

  // Copy command error path (the success path would overwrite the real clipboard).
  await c.request('workspace/executeCommand', { command: 'beautiful-csv.copyMarkdown', arguments: [uri, 0, 0] });
  const msg = await c.waitFor('window/showMessage', (p) => p.type === 1);
  assert.match(msg.message, /must have at least 2 records/);

  c.notify('textDocument/didClose', { textDocument: { uri } });
  const closed = await c.waitFor('textDocument/publishDiagnostics', (p) => p.uri === uri && p.diagnostics.length === 0);
  assert.deepEqual(closed.diagnostics, []);
});
