import { q } from './db.js';
import { now } from './util.js';

const DAY = 86400000;
const round2 = (n) => Math.round(n * 100) / 100;
const DEAD = new Set(['ملغي', 'مرتجع', 'مسترد']);

/** تقرير فترة: إيرادات، تحويل، سرعة أول رد، أفضل منتجات، أكثر الأسئلة. */
export function reportSummary({ days = 30 } = {}) {
  const n = Math.max(1, Math.min(365, Number(days) || 30));
  const to = now();
  const from = to - n * DAY;
  const orders = q.all('SELECT * FROM orders WHERE created_at BETWEEN ? AND ?', from, to);
  const live = orders.filter((o) => !DEAD.has(o.status));
  const revenue = round2(live.reduce((s, o) => s + (o.total || 0), 0));
  const refunds = round2(q.get('SELECT COALESCE(SUM(amount),0) AS s FROM order_refunds WHERE created_at BETWEEN ? AND ?', from, to).s);
  const byStatus = Object.fromEntries(q.all('SELECT status, COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM orders WHERE created_at BETWEEN ? AND ? GROUP BY status', from, to).map((r) => [r.status || '—', { n: r.n, total: round2(r.total) }]));

  const convs = q.get('SELECT COUNT(DISTINCT conversation_id) AS n FROM messages WHERE created_at BETWEEN ? AND ?', from, to).n;
  const convsWithOrders = new Set(orders.map((o) => o.conversation_id).filter(Boolean)).size;
  const inbound = q.get('SELECT COUNT(*) AS n FROM messages WHERE direction=? AND created_at BETWEEN ? AND ?', 'in', from, to).n;
  const outbound = q.get('SELECT COUNT(*) AS n FROM messages WHERE direction=? AND created_at BETWEEN ? AND ?', 'out', from, to).n;

  // أول رد: أول رسالة داخلة في الفترة، وأول رسالة خارجة بعدها لنفس المحادثة
  const firstIns = q.all(`SELECT conversation_id, MIN(created_at) AS t FROM messages WHERE direction='in' AND created_at BETWEEN ? AND ? GROUP BY conversation_id`, from, to);
  let sum = 0; let counted = 0;
  for (const r of firstIns) {
    const out = q.get(`SELECT MIN(created_at) AS t FROM messages WHERE conversation_id=? AND direction='out' AND created_at>=?`, r.conversation_id, r.t)?.t;
    if (out) { sum += out - r.t; counted++; }
  }

  const items = new Map();
  for (const o of live) for (const it of o.items || []) {
    const k = it.name || String(it.product_id);
    const cur = items.get(k) || { name: k, qty: 0, revenue: 0 };
    cur.qty += Number(it.qty) || 0; cur.revenue += Number(it.line_total) || 0; items.set(k, cur);
  }
  const topProducts = [...items.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10).map((x) => ({ ...x, revenue: round2(x.revenue) }));

  const topQuestions = q.all(`SELECT question, COUNT(*) AS n FROM unanswered WHERE created_at BETWEEN ? AND ? GROUP BY lower(trim(question)) ORDER BY n DESC LIMIT 10`, from, to);

  const series = [];
  for (let i = n - 1; i >= 0; i--) {
    const d0 = new Date(to - i * DAY); d0.setHours(0, 0, 0, 0);
    const start = d0.getTime(); const end = start + DAY;
    const os = orders.filter((o) => o.created_at >= start && o.created_at < end);
    series.push({ day: new Date(start).toISOString().slice(0, 10), orders: os.length, revenue: round2(os.filter((o) => !DEAD.has(o.status)).reduce((s, o) => s + (o.total || 0), 0)) });
  }

  return {
    from, to, days: n,
    orders: orders.length, revenue, refunds, net: round2(revenue - refunds), aov: live.length ? round2(revenue / live.length) : 0,
    conversations: convs, conversion: convs ? round2((convsWithOrders / convs) * 100) : 0, convs_with_orders: convsWithOrders,
    messages: { in: inbound, out: outbound },
    first_response_s: counted ? Math.round(sum / counted / 1000) : null, first_response_n: counted,
    by_status: byStatus, top_products: topProducts, top_questions: topQuestions, series,
  };
}
