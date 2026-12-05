import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

const healthy = (url) => fetch(`${url}/healthz`).then((r) => r.ok, () => false);

/** يشغّل السيرفر كعملية منفصلة، يستنى يرد، يشغّل الفحص، وبعدين يقفله */
async function withServer(env, check, { loader } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'im-start-'));
  const port = await freePort();
  let entry = 'src/server.js';
  if (loader) { entry = path.join(dir, 'loader.mjs'); fs.writeFileSync(entry, loader); }
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', entry], { cwd: ROOT, env: { ...process.env, ...env, PORT: String(port), DATA_DIR: dir }, stdio: 'ignore' });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  try {
    let ok = false;
    for (let i = 0; i < 100 && !ok && child.exitCode === null; i++) {
      await new Promise((r) => setTimeout(r, 100));
      ok = await healthy(`http://127.0.0.1:${port}`);
    }
    assert.ok(ok, `السيرفر ما ردش (exit code: ${child.exitCode})`);
    await check(port);
  } finally {
    child.kill();
    await exited;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('npm start: تشغيل src/server.js مباشرة بيفتح السيرفر (بما فيه ويندوز)', async () => {
  await withServer({}, () => {});
});

test('pm2: الملف بيتحمّل بـ import من ملف تاني (argv[1] مش server.js) والسيرفر لازم يفتح', async () => {
  // نفس اللي بيعمله ProcessContainerFork.js بتاع pm2 مع ملفات ESM
  const script = path.join(ROOT, 'src/server.js');
  await withServer({ pm_exec_path: script }, () => {}, { loader: "import { pathToFileURL } from 'node:url';\nawait import(pathToFileURL(process.env.pm_exec_path).href);\n" });
});

test('HOST=127.0.0.1: السيرفر بيسمع على العنوان ده بس (للتشغيل ورا nginx)', async () => {
  await withServer({ HOST: '127.0.0.1' }, async (port) => {
    assert.equal(await healthy(`http://[::1]:${port}`), false, 'السيرفر لسه بيرد على عنوان غير اللي في HOST');
  });
});
