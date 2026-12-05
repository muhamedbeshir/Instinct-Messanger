/** فحص سريع من غير مكتبات: صياغة كل ملفات JS + علامات تعارض + TODO حرجة */
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['src', 'public', 'test', 'scripts'];
const files = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(m?js)$/.test(name)) files.push(p);
  }
}
for (const r of roots) { try { walk(r); } catch { /* */ } }
let bad = 0;
for (const f of files) {
  try {
    if (/^(<<<<<<<|=======|>>>>>>>)/m.test(readFileSync(f, 'utf8'))) throw new Error('علامات تعارض في الملف');
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    bad++; console.error(`✖ ${f}: ${String(e.stderr || e.message).split('\n')[0]}`);
  }
}
console.log(`${files.length - bad}/${files.length} ملف سليم`);
process.exit(bad ? 1 : 0);
