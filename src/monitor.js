import fs from 'node:fs';
import { pq, pnotify, getPlatformSettings } from './platform.js';
import { platformAiStatus } from './ai/config.js';
import { runInTenant } from './tenancy.js';
import { openTenantDb, q } from './db.js';
import { DATA_DIR } from './config.js';
import { now } from './util.js';
import * as logger from './logger.js';

const MIN = 60000;
const ALERT_COOLDOWN = 30 * MIN;

/** فحص شامل: طابور، فشل، رسائل، ذكاء اصطناعي، قرص، ذاكرة */
export function collectStatus() {
  const tenants = pq.all('SELECT id,name,slug FROM tenants');
  let pending = 0; let running = 0; let failedJobs = 0; let failedMessages = 0; let errorsHour = 0; let lastIn = 0; let lastOut = 0; let oldestPending = 0;
  const perTenant = [];
  for (const t of tenants) {
    try {
      runInTenant(t.id, () => {
        openTenantDb(t.id);
        const p = q.get(`SELECT COUNT(*) AS n, MIN(run_at) AS oldest FROM jobs WHERE status='pending'`).n;
        const old = q.get(`SELECT MIN(run_at) AS t FROM jobs WHERE status='pending'`).t || 0;
        const f = q.get(`SELECT COUNT(*) AS n FROM jobs WHERE status='failed'`).n;
        const fm = q.get(`SELECT COUNT(*) AS n FROM messages WHERE status='failed'`).n;
        const errs = q.get(`SELECT COUNT(*) AS n FROM logs WHERE level IN ('error','warn') AND created_at>?`, now() - 60 * MIN).n;
        const li = q.get(`SELECT MAX(created_at) AS t FROM messages WHERE direction='in'`).t || 0;
        const lo = q.get(`SELECT MAX(created_at) AS t FROM messages WHERE direction='out'`).t || 0;
        pending += p; running += q.get(`SELECT COUNT(*) AS n FROM jobs WHERE status='running'`).n;
        failedJobs += f; failedMessages += fm; errorsHour += errs;
        lastIn = Math.max(lastIn, li); lastOut = Math.max(lastOut, lo);
        if (old && (!oldestPending || old < oldestPending)) oldestPending = old;
        perTenant.push({ id: t.id, name: t.name, pending: p, failed_jobs: f, failed_messages: fm });
      });
    } catch (e) { logger.warn('monitor', `tenant ${t.id}: ${e.message}`); }
  }
  let disk = { used_pct: 0, free_gb: 0 };
  try {
    const st = fs.statfsSync(DATA_DIR);
    const total = st.blocks * st.bsize; const free = st.bavail * st.bsize;
    disk = { used_pct: Math.round(((total - free) / total) * 100), free_gb: Math.round((free / 1024 ** 3) * 10) / 10 };
  } catch { /* */ }
  const ai = platformAiStatus();
  return {
    at: now(), uptime_s: Math.round(process.uptime()), node: process.version,
    tenants: { total: tenants.length }, pending, running, failed_jobs: failedJobs, failed_messages: failedMessages,
    errors_hour: errorsHour, last_in: lastIn, last_out: lastOut, oldest_pending_ms: oldestPending ? now() - oldestPending : 0,
    ai: { provider: ai.provider, label: ai.label, key_set: ai.key_set, model: ai.model },
    disk, memory_mb: Math.round(process.memoryUsage().rss / 1024 / 1024), per_tenant: perTenant,
  };
}

export function evaluate(s) {
  const cfg = getPlatformSettings().monitor;
  const issues = [];
  if (!s.ai.key_set && process.env.NODE_ENV === 'production') issues.push({ key: 'ai_missing', level: 'critical', message: 'مفيش مفتاح ذكاء اصطناعي على المنصة: البوت مش هيرد.' });
  if (s.oldest_pending_ms > (cfg.queue_minutes || 15) * MIN) issues.push({ key: 'queue_backlog', level: 'warn', message: `فيه مهام معلّقة من ${Math.round(s.oldest_pending_ms / MIN)} دقيقة (${s.pending} مهمة).` });
  if (s.failed_jobs >= (cfg.failed_jobs || 5)) issues.push({ key: 'failed_jobs', level: 'warn', message: `${s.failed_jobs} مهمة فاشلة في الطابور.` });
  if (s.failed_messages >= (cfg.failed_messages || 5)) issues.push({ key: 'failed_messages', level: 'warn', message: `${s.failed_messages} رسالة ما اتبعتتش.` });
  if (s.disk.used_pct >= (cfg.disk_percent || 90)) issues.push({ key: 'disk', level: 'critical', message: `مساحة القرص مستهلكة ${s.disk.used_pct}% (فاضي ${s.disk.free_gb}GB).` });
  if (s.errors_hour >= (cfg.error_alerts_per_hour || 20)) issues.push({ key: 'errors', level: 'warn', message: `${s.errors_hour} خطأ/تحذير في آخر ساعة.` });
  return issues;
}

async function telegram(text) {
  const m = getPlatformSettings().monitor;
  if (!m.telegram_bot_token || !m.telegram_chat_id) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${m.telegram_bot_token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: m.telegram_chat_id, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15000),
    });
    return r.ok;
  } catch { return false; }
}

const last = () => {
  const r = pq.get(`SELECT value FROM monitor_state WHERE key='last'`);
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
};

export async function runMonitor({ force = false } = {}) {
  const s = collectStatus();
  const issues = evaluate(s);
  pq.run(`INSERT INTO monitor_state(key,value) VALUES('last',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, JSON.stringify({ ...s, issues }));
  const cfg = getPlatformSettings().monitor;
  const alerts = [];
  if (cfg.enabled) {
    // تنبيه إعادة تشغيل (معلومة)
    if (s.uptime_s < 180) {
      const prev = pq.get(`SELECT sent_at FROM monitor_alerts WHERE key='restart'`);
      if (!prev || now() - prev.sent_at > 30 * MIN) {
        pq.run(`INSERT INTO monitor_alerts(key,sent_at) VALUES('restart',?) ON CONFLICT(key) DO UPDATE SET sent_at=excluded.sent_at`, now());
        alerts.push({ key: 'restart', level: 'info', message: 'السيرفر اتعمله تشغيل/إعادة تشغيل.' });
      }
    }
    for (const issue of issues) {
      const prev = pq.get(`SELECT sent_at FROM monitor_alerts WHERE key=?`, issue.key);
      if (!force && prev && now() - prev.sent_at < ALERT_COOLDOWN) continue;
      pq.run(`INSERT INTO monitor_alerts(key,sent_at) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET sent_at=excluded.sent_at`, issue.key, now());
      alerts.push(issue);
    }
  }
  for (const a of alerts) {
    pq.run('INSERT INTO monitor_events(level,key,message,created_at) VALUES(?,?,?,?)', a.level, a.key, a.message, now());
    pnotify({ kind: a.level === 'critical' ? 'critical' : 'monitor', title: `مراقبة: ${a.message}`, body: `طابور ${s.pending} · فشل ${s.failed_jobs} مهمة · ${s.failed_messages} رسالة`, link: '/admin/#/health' });
    await telegram(`⚠️ Instinct Messenger\n${a.message}\n\nطابور: ${s.pending} · مهام فاشلة: ${s.failed_jobs} · رسائل فاشلة: ${s.failed_messages} · قرص: ${s.disk.used_pct}%`);
  }
  // ping خارجي (healthchecks.io) لما كله تمام
  if (cfg.ping_url && !issues.some((i) => i.level === 'critical')) {
    try { await fetch(cfg.ping_url, { signal: AbortSignal.timeout(10000) }); } catch { /* */ }
  }
  // تنظيف الأحداث القديمة
  pq.run('DELETE FROM monitor_events WHERE created_at < ?', now() - 30 * 86400000);
  return { status: s, issues, alerts };
}

export async function testAlert() {
  const m = getPlatformSettings().monitor;
  if (!m.telegram_bot_token || !m.telegram_chat_id) throw new Error('حط Telegram Bot Token و Chat ID الأول');
  const ok = await telegram('✅ اختبار تنبيهات Instinct Messenger: المراقبة شغالة.');
  if (!ok) throw new Error('تليجرام رفض الرسالة. اتأكد من التوكن والـ Chat ID.');
  return { ok: true };
}

export function monitorSnapshot() {
  const s = last();
  const events = pq.all('SELECT * FROM monitor_events ORDER BY id DESC LIMIT 50');
  return { status: s, events };
}

let started = false;
export function startMonitor() {
  if (started) return; started = true;
  const tick = () => runMonitor().catch((e) => logger.error('monitor', e.message));
  const schedule = () => {
    const min = Math.max(1, Number(getPlatformSettings().monitor.interval_min) || 5);
    setTimeout(async () => { await tick(); schedule(); }, min * MIN);
  };
  setTimeout(async () => { await tick(); schedule(); }, 15000);
}
