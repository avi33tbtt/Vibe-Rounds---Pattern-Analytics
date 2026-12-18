'use strict';
// Tracker helper, so a session does not have to load tracker files to find or archive a row.
//   node tools/tracker.js next | done <id> "note" | archive <id> | check
const fs = require('fs');
const path = require('path');

const LIMITS = { 'TRACKER.md': 7168, 'PLAN.md': 3072, plan: 7168, tracker: 4096 };
const ROW = /^\| ([A-Z]+\d+[a-z]?) \|/;
const read = (f) => fs.readFileSync(f, 'utf8');
const cells = (l) => l.split('|').slice(1, -1).map((c) => c.trim());

// phases in the order of the PHASES table in TRACKER.md
function phases(root) {
  return read(path.join(root, 'TRACKER.md')).split('\n')
    .map((l) => l.match(/^\| ([A-Z]+(?:-cases)?) \|.*`(tracker\/PHASE-[^`]+)` \| (\w+) \|/))
    .filter(Boolean).map((m) => ({ code: m[1], file: m[2], status: m[3] }));
}
function liveRows(root) {
  const out = [];
  for (const p of phases(root)) {
    const f = path.join(root, p.file);
    if (!fs.existsSync(f)) continue;
    for (const line of read(f).split('\n')) {
      if (!ROW.test(line)) continue;
      const c = cells(line);
      out.push({ id: c[0], needs: c[1] ? c[1].split(/,\s*/) : [], size: c[2], status: c[4], line, phase: p });
    }
  }
  return out;
}
const met = (rows, need) => !rows.some((r) => r.id === need || r.id.replace(/[a-z]$/, '') === need);

function next(root) {
  const rows = liveRows(root);
  return rows.find((r) => r.phase.status === 'OPEN' && r.status === 'TODO' && r.needs.every((n) => met(rows, n))) || null;
}

function archive(root, id, note, date) {
  const row = liveRows(root).find((r) => r.id === id);
  if (!row) throw new Error(`no live row ${id}`);
  const file = path.join(root, row.phase.file);
  const dir = path.join(root, 'docs/archive/tracker');
  fs.mkdirSync(dir, { recursive: true });
  let line = row.line;
  if (note !== undefined) {
    const c = cells(line);
    line = `| ${c[0]} | ${c[1]} | ${c[2]} | ${c[3]} | DONE | ${date} | ${c[6]} | ${note.replace(/[|\n]/g, ' ')} |`;
  }
  fs.appendFileSync(path.join(dir, `PHASE-${row.phase.code}.md`), line + '\n');
  const rest = read(file).split('\n').filter((l) => l !== row.line).join('\n');
  fs.writeFileSync(file, rest);
  if (!rest.split('\n').some((l) => ROW.test(l))) fs.unlinkSync(file);   // every row is already in the archive
}

// keep the last 10 log lines
function trimLog(root) {
  const f = path.join(root, 'tracker/LOG.md');
  const lines = read(f).trimEnd().split('\n');
  const first = lines.findIndex((l) => /^\| \d{4}-/.test(l));
  const old = first < 0 ? [] : lines.splice(first + 10);
  if (!old.length) return;
  fs.writeFileSync(f, lines.join('\n') + '\n');
  fs.mkdirSync(path.join(root, 'docs/archive'), { recursive: true });
  fs.appendFileSync(path.join(root, 'docs/archive/LOG.md'), old.join('\n') + '\n');
}

function check(root) {
  const bad = [];
  const size = (f, max) => { if (fs.statSync(path.join(root, f)).size > max) bad.push(`${f} is over ${max} bytes`); };
  size('TRACKER.md', LIMITS['TRACKER.md']);
  size('PLAN.md', LIMITS['PLAN.md']);
  for (const d of ['plan', 'plan/cascade']) for (const n of fs.readdirSync(path.join(root, d))) if (n.endsWith('.md')) size(`${d}/${n}`, LIMITS.plan);
  for (const n of fs.readdirSync(path.join(root, 'tracker'))) if (n.startsWith('PHASE-')) size(`tracker/${n}`, LIMITS.tracker);
  const rows = liveRows(root);
  const archiveDir = path.join(root, 'docs/archive/tracker');
  const done = fs.readdirSync(archiveDir).flatMap((n) => read(path.join(archiveDir, n)).split('\n')).map((l) => l.match(ROW)).filter(Boolean).map((m) => m[1]);
  const known = new Set([...done, ...rows.map((r) => r.id)]);
  if (new Set(rows.map((r) => r.id)).size !== rows.length) bad.push('duplicate live row id');
  for (const r of rows) {
    if (done.includes(r.id)) bad.push(`${r.id} is live and archived`);
    for (const n of r.needs) if (!known.has(n)) bad.push(`${r.id} needs unknown row ${n}`);
  }
  for (const m of read(path.join(root, 'PLAN.md')).matchAll(/`(plan\/[^`]+\.md)`/g)) if (!fs.existsSync(path.join(root, m[1]))) bad.push(`PLAN.md names missing ${m[1]}`);
  return bad;
}

module.exports = { liveRows, next, archive, trimLog, check };

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const [cmd, id, note] = process.argv.slice(2);
  if (cmd === 'next') { const r = next(root); console.log(r ? `${r.phase.file}\n${r.line}` : 'no open row'); }
  else if (cmd === 'done' && id && note) { archive(root, id, note, new Date().toISOString().slice(0, 10)); trimLog(root); }
  else if (cmd === 'archive' && id) archive(root, id);
  else if (cmd === 'check') { const b = check(root); console.log(b.join('\n') || 'ok'); process.exitCode = b.length ? 1 : 0; }
  else { console.log('usage: next | done <id> "note" | archive <id> | check'); process.exitCode = 1; }
}
