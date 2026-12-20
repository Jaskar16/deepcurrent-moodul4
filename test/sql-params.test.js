// Parameterised queries only: no ${...} or string + inside any prepare()/exec() call in src/ and scripts/.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? jsFiles(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []
  );
}

// The text of each db.prepare(...) / db.exec(...) call, up to its matching closing parenthesis.
function sqlCalls(source) {
  const calls = [];
  const re = /\.(prepare|exec)\(/g;
  let m;
  while ((m = re.exec(source))) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < source.length && depth; i++) {
      if (source[i] === '(') depth++;
      else if (source[i] === ')') depth--;
    }
    calls.push(source.slice(m.index, i));
  }
  return calls;
}

test('every SQL call uses placeholders, never built strings', async (t) => {
  const files = [...jsFiles(path.join(ROOT, 'src')), ...jsFiles(path.join(ROOT, 'scripts'))];
  const bad = [];
  let total = 0;
  // scripts/dump.js is the one exception: it quotes table names it read from sqlite_master
  // (our own schema), because SQLite can't take a table name as a ? parameter. It never sees user input.
  const allowed = new Set([path.join(ROOT, 'scripts', 'dump.js')]);
  for (const f of files.filter((x) => !allowed.has(x))) {
    for (const call of sqlCalls(fs.readFileSync(f, 'utf8'))) {
      total++;
      // exec(sql) in migrate.js runs the repo's own migration files, never user input.
      if (/\$\{/.test(call) || /['"`]\s*\+|\+\s*['"`]/.test(call)) bad.push(`${path.relative(ROOT, f)}: ${call.slice(0, 80)}`);
    }
  }
  await check(t, `No interpolation or concatenation in ${total} prepare/exec calls`, total > 20 && bad.length === 0, bad.join(' | ') || `${total} calls clean`);
});
