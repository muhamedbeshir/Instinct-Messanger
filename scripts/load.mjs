/** اختبار حمل بسيط: BASE_URL=https://... npm run load -- [requests] [concurrency] */
const base = (process.env.BASE_URL || 'http://127.0.0.1:3737').replace(/\/$/, '');
const total = Math.max(1, Number(process.argv[2]) || 200);
const concurrency = Math.max(1, Number(process.argv[3]) || 10);
const paths = ['/healthz', '/', '/privacy', '/terms', '/admin/', '/shared/base.css'];
const times = []; let errors = 0;
let i = 0;
async function worker() {
  while (i < total) {
    const n = i++;
    const url = base + paths[n % paths.length];
    const t0 = performance.now();
    try {
      const r = await fetch(url, { headers: { 'accept-encoding': 'gzip' } });
      await r.arrayBuffer();
      if (!r.ok) errors++;
    } catch { errors++; }
    times.push(performance.now() - t0);
  }
}
const start = performance.now();
await Promise.all(Array.from({ length: concurrency }, worker));
times.sort((a, b) => a - b);
const pct = (p) => times[Math.min(times.length - 1, Math.floor(times.length * p))] || 0;
console.log(JSON.stringify({ base, total, concurrency, errors, rps: Math.round((total / (performance.now() - start)) * 1000), p50_ms: Math.round(pct(0.5)), p95_ms: Math.round(pct(0.95)), max_ms: Math.round(times.at(-1) || 0) }, null, 2));
process.exit(errors ? 1 : 0);
