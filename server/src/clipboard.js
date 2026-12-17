'use strict';

const { spawn } = require('node:child_process');

// Candidate clipboard tools for a platform, in the order they are tried.
function tools(platform, env) {
  if (platform === 'darwin') return [{ cmd: 'pbcopy', args: [], env: { LC_CTYPE: 'UTF-8' } }];
  if (platform === 'win32') {
    return [{
      cmd: 'powershell',
      args: ['-NoProfile', '-Command', '[Console]::InputEncoding=[System.Text.Encoding]::UTF8; $input | Set-Clipboard'],
    }];
  }
  if (env.WAYLAND_DISPLAY) return [{ cmd: 'wl-copy', args: [] }];
  return [{ cmd: 'xclip', args: ['-selection', 'clipboard'] }, { cmd: 'xsel', args: ['--clipboard', '--input'] }];
}

function run(tool, text) {
  return new Promise((resolve, reject) => {
    // stdout/stderr are ignored because xclip and wl-copy keep running to serve the selection.
    const child = spawn(tool.cmd, tool.args, { stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, ...tool.env } });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`${tool.cmd} timed out`)); }, 5000);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(); else reject(new Error(`${tool.cmd} exited with code ${code}`));
    });
    child.stdin.on('error', () => {}); // surfaced through 'exit' or 'error'
    child.stdin.end(text, 'utf8');
  });
}

// Resolves when the text is on the clipboard. Rejects with a message naming the missing tool.
async function copy(text, platform = process.platform, env = process.env) {
  const candidates = tools(platform, env);
  for (let i = 0; i < candidates.length; i++) {
    try {
      await run(candidates[i], text);
      return;
    } catch (err) {
      const missing = err && err.code === 'ENOENT';
      if (missing && i + 1 < candidates.length) continue;
      if (missing) throw new Error(`clipboard tool not found: install ${candidates.map((c) => c.cmd).join(' or ')}`);
      throw new Error(`${candidates[i].cmd} failed: ${err.message}`);
    }
  }
}

module.exports = { copy, tools };
