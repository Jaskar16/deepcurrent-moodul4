// CSP hashes of the inline scripts in the public views (module 3's small head scripts). The policy allows exactly these
// scripts, so no 'unsafe-inline' is needed. Read once at start; a new inline script in a view is picked up by itself.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// The inline scripts of one template as the browser sees them: without Handlebars comments (one of them may name a
// script tag) and with LF line ends, because the HTML parser turns CRLF into LF before a script is hashed. A checkout
// with Windows line ends would otherwise give a hash that blocks the script.
export function inlineScripts(template) {
  const source = template
    .replace(/\{\{!--[\s\S]*?--\}\}|\{\{![^}]*\}\}/g, '')
    .replace(/\r\n?/g, '\n');
  return [...source.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
}

export const cspHash = (script) => `'sha256-${crypto.createHash('sha256').update(script).digest('base64')}'`;

export function inlineScriptHashes(...dirs) {
  const files = dirs.flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.hbs')).map((f) => path.join(dir, f)));
  return [...new Set(files.flatMap((f) => inlineScripts(fs.readFileSync(f, 'utf8'))).map(cspHash))];
}
