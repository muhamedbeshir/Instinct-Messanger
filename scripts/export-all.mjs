/**
 * تصدير كل المتاجر من قواعد SQLite إلى JSONL (تحضيرًا للانتقال لـ Postgres أو نسخة احتياطية).
 * الاستخدام: node scripts/export-all.mjs [مجلد-الخرج]
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const outDir = process.argv[2] || path.join(process.cwd(), 'export-all');
fs.mkdirSync(outDir, { recursive: true });

const pdb = new DatabaseSync(path.join(dataDir, 'platform.db'));
const tenants = pdb.prepare('SELECT * FROM tenants').all();
fs.writeFileSync(path.join(outDir, 'platform.jsonl'), pdb.prepare('SELECT * FROM plans').all().map((r) => JSON.stringify({ table: 'plans', row: r })).join('\n'));
for (const t of tenants) {
  const file = path.join(dataDir, 'tenants', String(t.id), 'app.db');
  if (!fs.existsSync(file)) continue;
  const db = new DatabaseSync(file);
  const lines = [];
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
    for (const row of db.prepare(`SELECT * FROM ${name}`).all()) lines.push(JSON.stringify({ tenant: t.id, table: name, row }));
  }
  fs.writeFileSync(path.join(outDir, `tenant-${t.id}.jsonl`), lines.join('\n'));
  console.log(`tenant ${t.id} (${t.slug}): ${lines.length} صف`);
}
console.log(`تم التصدير إلى ${outDir}`);
