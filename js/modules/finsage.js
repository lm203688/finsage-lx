/* FinSage business module: local-first budget + spending review (BYOK statement reading).
   Flow: add transactions by hand, import a CSV statement, or read a PDF page with your
   own key -> local categorisation + monthly budgets -> anomaly flags + monthly review.
   v1 does not connect to any bank, does not give investment/tax/financial-planning
   advice, and is not a receipt-ledger or OCR archive (that is ReceiptSnap).
   Factory module contract: MODULE = { id, title, order, init(ctx), render(el) }.
   Limits are soft (localStorage, resettable by clearing storage). */
import { makeLimit } from './limit.js';

export const MODULE = {
  id: 'finsage',
  title: 'Budget',
  order: 70,
  async init(ctx) {
    const api = makeFinSage(ctx.config, ctx);
    ctx.finsage = api;
    return api;
  },
  render(el) { el.__api.render(el); }
};

const CATEGORIES = ['Food', 'Transport', 'Housing', 'Utilities', 'Subscriptions', 'Shopping', 'Health', 'Travel', 'Other'];

const RULES = [
  { re: /grocery|supermarket|food|restaurant|cafe|coffee|lunch|dinner|meal|bakery/, cat: 'Food' },
  { re: /uber|lyft|metro|bus|train|subway|fuel|gas station|parking|taxi|transit/, cat: 'Transport' },
  { re: /rent|mortgage|lease|landlord|hoa/, cat: 'Housing' },
  { re: /electric|water bill|internet|phone|utility|broadband|energy/, cat: 'Utilities' },
  { re: /netflix|spotify|disney|hulu|subscription|membership|prime video|icloud|gym/, cat: 'Subscriptions' },
  { re: /amazon|walmart|target|shopping|store|best buy|mall/, cat: 'Shopping' },
  { re: /pharmacy|doctor|dental|clinic|hospital|health|vitamin/, cat: 'Health' },
  { re: /flight|airline|hotel|airbnb|travel|booking|train ticket/, cat: 'Travel' }
];

export function makeFinSage(config, ctx) {
  const cfg = config || {};
  const txLimit = makeLimit({ prefix: cfg.txLimitPrefix || 'finsage_tx_', max: cfg.txMax || 10 });
  const aiLimit = (ctx && ctx.limit) || makeLimit({ prefix: 'finsage_ai_', max: 10 });

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function nowIso() { return new Date().toISOString(); }
  function ts(v) { const n = Number(v); return isFinite(n) ? n : (Date.parse(String(v || '')) || 0); }
  function monthOf(date) { return String(date || '').slice(0, 7); }
  function thisMonth() { return new Date().toISOString().slice(0, 7); }

  /* ---------- transactions ---------- */

  async function list(month) {
    const rows = await ctx.db.getAll('tx');
    const sorted = rows.sort((a, b) => ts(b.date) - ts(a.date) || ts(b.updatedAt) - ts(a.updatedAt));
    return month ? sorted.filter((r) => monthOf(r.date) === month) : sorted;
  }

  async function addTx(rec, source) {
    const desc = String(rec.desc || '').trim();
    const amount = Number(rec.amount);
    if (!desc) return { ok: false, error: 'Enter a description.' };
    if (!isFinite(amount) || amount <= 0) return { ok: false, error: 'Enter a positive amount.' };
    if (Number(txLimit.remaining()) <= 0) {
      return { ok: false, error: 'Transaction limit reached for this month (up to ' + txLimit.max + '). Pro removes the limit.' };
    }
    const row = {
      date: String(rec.date || new Date().toISOString().slice(0, 10)),
      desc,
      amount,
      type: String(rec.type === 'income' ? 'income' : 'expense'),
      category: String(rec.category || classify(desc)),
      source: String(source || 'manual'),
      createdAt: nowIso(),
      updatedAt: nowIso()
    };
    const id = await ctx.db.add('tx', row);
    txLimit.recordUsage();
    return { ok: true, id };
  }

  async function saveTx(id, changes) {
    const cur = await ctx.db.get('tx', id);
    if (!cur) return { ok: false, error: 'Transaction not found.' };
    const c = Object.assign({}, changes || {});
    const next = await ctx.db.update('tx', id, c);
    if (!next) return { ok: false, error: 'Transaction not found.' };
    return { ok: true };
  }

  async function removeTx(id) { return ctx.db.remove('tx', id); }

  /* ---------- budgets ---------- */

  async function listBudgets() {
    const rows = await ctx.db.getAll('budgets');
    return rows.sort((a, b) => (a.category || '').localeCompare(b.category || ''));
  }

  async function setBudget(category, amount) {
    category = String(category || '').trim();
    const amt = Number(amount);
    if (!category) return { ok: false, error: 'Choose a category.' };
    if (!isFinite(amt) || amt <= 0) return { ok: false, error: 'Enter a positive budget amount.' };
    const rows = await ctx.db.getAll('budgets');
    const existing = rows.find((r) => r.category === category);
    if (existing) {
      await ctx.db.update('budgets', existing.id, { amount: amt, updatedAt: nowIso() });
      return { ok: true, id: existing.id };
    }
    const id = await ctx.db.add('budgets', { category, amount: amt, createdAt: nowIso(), updatedAt: nowIso() });
    return { ok: true, id };
  }

  async function removeBudget(id) { return ctx.db.remove('budgets', id); }

  /* ---------- categorisation ---------- */

  function classify(desc) {
    const s = String(desc || '').toLowerCase();
    for (const r of RULES) if (r.re.test(s)) return r.cat;
    return 'Other';
  }

  function normalizeItems(raw) {
    const arr = Array.isArray(raw) ? raw : (Array.isArray(raw && raw.items) ? raw.items : []);
    return arr.map((it) => ({
      date: String(it.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
      desc: String(it.desc || ''),
      amount: Math.abs(Number(it.amount) || 0),
      category: String(it.category || classify(it.desc || '')),
      type: String(it.type === 'income' ? 'income' : 'expense')
    })).filter((it) => it.desc && it.amount > 0);
  }

  /* ---------- statement import ---------- */

  function parseCsv(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
    const rows = [];
    for (const line of lines) {
      if (/date|description|merchant|amount/i.test(line) && !/\d/.test(line)) continue;
      const cols = splitCsvLine(line);
      if (cols.length < 2) continue;
      const amount = findAmount(cols);
      if (amount == null) continue;
      const date = cols.find((c) => /^\d{4}-\d{2}-\d{2}$/.test(c)) || null;
      const desc = cols.map((c) => c).filter((c) => !/^\d{4}-\d{2}-\d{2}$/.test(c) && !isMoney(c)).join(' ').replace(/\s+/g, ' ').trim();
      rows.push({ date: date || new Date().toISOString().slice(0, 10), desc, amount, category: classify(desc), type: amount < 0 ? 'expense' : 'expense' });
    }
    return rows.filter((r) => r.desc);
  }

  function splitCsvLine(line) {
    const out = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ',' || ch === ';' || ch === '\t') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((c) => c.trim());
  }

  function isMoney(v) { const n = Number(String(v).replace(/[$,]/g, '')); return isFinite(n) && n !== 0; }
  function findAmount(cols) {
    for (let i = cols.length - 1; i >= 0; i--) {
      const n = Number(String(cols[i]).replace(/[$,]/g, ''));
      if (isFinite(n) && n !== 0) return n;
    }
    return null;
  }

  async function importCsv(text) {
    const items = parseCsv(text);
    if (!items.length) return { ok: false, error: 'No line items found in the CSV.' };
    let added = 0;
    for (const it of items) {
      const r = await addTx(it, 'csv');
      if (r.ok) added++;
    }
    return { ok: true, added, skipped: items.length - added };
  }

  async function readImageFile(file) {
    if (!ctx.settings || !ctx.gemini) return { ok: false, error: 'AI is not configured.' };
    const key = ctx.settings.getKey() || '';
    if (!key) return { ok: false, error: 'No API key. Add your key in Settings first.' };
    if (!ctx.pro.isPro() && !aiLimit.canUse()) {
      return { ok: false, error: 'AI limit reached for this month (up to ' + aiLimit.max + '). Pro removes the limit.' };
    }
    const dataUrl = await fileToDataUrl(file);
    const b64 = String(dataUrl).split(',')[1] || '';
    const mime = (String(file.type || 'image/png').match(/^image\/(png|jpeg|webp)$/) || ['', 'image/png'])[1];
    const parts = [
      { text: (cfg.aiPrompt || 'Read this bill or statement image and return the line items as JSON.') },
      { inlineData: { mimeType: mime, data: b64 } }
    ];
    const r = await ctx.gemini.extract({}, { apiKey: key, provider: 'gemini', toParts: parts });
    if (!r.ok) return r;
    const items = normalizeItems(r.data);
    if (!items.length) return { ok: false, error: 'No line items recognised. Try a clearer image.' };
    aiLimit.recordUsage();
    return { ok: true, items };
  }

  async function readPdfFile(file) {
    if (!ctx.settings || !ctx.gemini) return { ok: false, error: 'AI is not configured.' };
    const key = ctx.settings.getKey() || '';
    if (!key) return { ok: false, error: 'No API key. Add your key in Settings first.' };
    if (!ctx.pro.isPro() && !aiLimit.canUse()) {
      return { ok: false, error: 'AI limit reached for this month (up to ' + aiLimit.max + '). Pro removes the limit.' };
    }
    let dataUrl;
    try {
      dataUrl = await renderPdfFirstPage(file);
    } catch (e) {
      return { ok: false, error: 'Could not read the PDF: ' + ((e && e.message) || 'unknown error') + '.' };
    }
    const b64 = String(dataUrl).split(',')[1] || '';
    const parts = [
      { text: (cfg.aiPrompt || 'Read this statement page image and return the line items as JSON.') },
      { inlineData: { mimeType: 'image/png', data: b64 } }
    ];
    const r = await ctx.gemini.extract({}, { apiKey: key, provider: 'gemini', toParts: parts });
    if (!r.ok) return r;
    const items = normalizeItems(r.data);
    if (!items.length) return { ok: false, error: 'No line items recognised. Try a clearer page.' };
    aiLimit.recordUsage();
    return { ok: true, items };
  }

  let _pdfjs = null;
  async function getPdfjs() {
    if (_pdfjs) return _pdfjs;
    _pdfjs = await import('../vendor/pdfjs/pdf.mjs');
    if (!_pdfjs.GlobalWorkerOptions.workerSrc) {
      _pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.mjs', import.meta.url).toString();
    }
    return _pdfjs;
  }

  async function renderPdfFirstPage(file) {
    const pdfjs = await getPdfjs();
    const buf = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: buf, useWorkerFetch: false, isEvalSupported: false }).promise;
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const g = canvas.getContext('2d');
    await page.render({ canvasContext: g, viewport }).promise;
    return canvas.toDataURL('image/png');
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(file);
    });
  }

  /* ---------- anomaly + review ---------- */

  function summarize(items, month) {
    const out = {};
    for (const it of items) {
      if (it.type !== 'expense') continue;
      if (month && monthOf(it.date) !== month) continue;
      const k = it.category || 'Other';
      out[k] = (out[k] || 0) + Math.abs(Number(it.amount) || 0);
    }
    return out;
  }

  function prevMonth(month) {
    const d = new Date((month || thisMonth()) + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() - 1);
    return d.toISOString().slice(0, 7);
  }

  /* Local rule engine: flag a category when this month is ~50% above the same
     category's average over the previous 3 months and the delta is meaningful. */
  function anomalyFlags(items, month) {
    const cur = summarize(items, month);
    const flags = [];
    const m = month || thisMonth();
    for (const k of Object.keys(cur)) {
      const hist = items.filter((it) => it.type === 'expense' && it.category === k && monthOf(it.date) < m && monthOf(it.date) >= prev3Months(m));
      const total = hist.reduce((a, it) => a + Math.abs(Number(it.amount) || 0), 0);
      const n = new Set(hist.map((it) => monthOf(it.date))).size || 1;
      const avg = total / n;
      if (avg > 0 && cur[k] > avg * 1.5 && (cur[k] - avg) > 25) {
        flags.push({ category: k, current: Math.round(cur[k] * 100) / 100, average: Math.round(avg * 100) / 100, severity: cur[k] > avg * 2 ? 'high' : 'medium' });
      }
    }
    return flags.sort((a, b) => (b.current - b.average) - (a.current - a.average));
  }

  function prev3Months(month) {
    const d = new Date(month + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() - 3);
    return d.toISOString().slice(0, 7);
  }

  function buildReview(items, budgets, month) {
    const m = month || thisMonth();
    const spent = summarize(items, m);
    const income = items.filter((it) => it.type === 'income' && monthOf(it.date) === m)
      .reduce((a, it) => a + Math.abs(Number(it.amount) || 0), 0);
    const totalSpent = Object.keys(spent).reduce((a, k) => a + spent[k], 0);
    const lines = [];
    lines.push('# Monthly spending review \u2014 ' + m);
    lines.push('');
    lines.push('**Total spent:** ' + money(totalSpent) + (income ? ' \u00b7 **Income:** ' + money(income) : ''));
    lines.push('');
    lines.push('## By category');
    const cats = Object.keys(spent).sort((a, b) => spent[b] - spent[a]);
    for (const k of cats) {
      const b = budgets.find((x) => x.category === k);
      const line = '- **' + k + '**: ' + money(spent[k]) + (b ? ' of ' + money(b.amount) + ' budget (' + Math.round((spent[k] / b.amount) * 100) + '%)' : '');
      lines.push(line);
    }
    const flags = anomalyFlags(items, m);
    lines.push('');
    lines.push('## Anomalies');
    if (!flags.length) lines.push('_None flagged this month._');
    for (const f of flags) {
      lines.push('- ' + f.category + ': ' + money(f.current) + ' vs ' + money(f.average) + ' average (' + (f.severity === 'high' ? 'high' : 'medium') + ')');
    }
    lines.push('');
    lines.push('## Notes');
    for (const k of cats) {
      const b = budgets.find((x) => x.category === k);
      if (b && spent[k] > b.amount) lines.push('- ' + k + ' is ' + money(spent[k] - b.amount) + ' over budget. Consider trimming it next month.');
      else if (b && spent[k] > b.amount * 0.85) lines.push('- ' + k + ' is near its budget. Keep an eye on it.');
    }
    if (!cats.some((k) => { const b = budgets.find((x) => x.category === k); return b && spent[k] > b.amount; })) {
      lines.push('_No category is over budget._');
    }
    return lines.join('\n');
  }

  function money(v) { return '$' + (Math.round((Number(v) || 0) * 100) / 100).toFixed(2); }

  /* ---------- exports ---------- */

  function download(name, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportCsv() {
    const rows = await list();
    if (!rows.length) return 0;
    const header = 'date,description,category,amount,type,source';
    const body = rows.map((r) => [r.date, '"' + String(r.desc || '').replace(/"/g, '""') + '"', r.category, r.amount, r.type, r.source].join(',')).join('\n');
    download('finsage-transactions.csv', header + '\n' + body, 'text/csv');
    return rows.length;
  }

  async function exportReview(month) {
    const items = await list();
    const budgets = await listBudgets();
    const md = buildReview(items, budgets, month || thisMonth());
    download('finsage-review-' + (month || thisMonth()) + '.md', md, 'text/markdown');
    return 1;
  }

  /* ---------- UI ---------- */

  function renderLimits(el) {
    const node = el.querySelector('[data-x="limits"]');
    if (node) node.textContent = 'Free limits this month \u2014 transactions: ' + txLimit.remaining() + '/' + txLimit.max +
      ' \u00b7 AI: ' + aiLimit.remaining() + '/' + aiLimit.max + '.';
  }

  async function renderList(el) {
    const rows = await list();
    const box = el.querySelector('[data-x="list"]');
    if (!rows.length) {
      box.innerHTML = '<p class="empty">No transactions yet. Add one by hand, import a CSV, or read a PDF page with your key.</p>';
      return;
    }
    box.innerHTML = rows.map((r) =>
      '<div class="add-form" data-tx="' + r.id + '">' +
        '<div class="row between"><span><strong>' + esc(r.desc) + '</strong> <span class="chip">' + esc(r.category) + '</span></span>' +
        '<span class="muted small">' + money(r.amount) + ' \u00b7 ' + esc(r.date) + '</span></div>' +
        '<div class="row"><button class="ghost" data-del="' + r.id + '">Delete</button></div>' +
      '</div>').join('');
    box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this transaction?')) return;
      await removeTx(Number(b.dataset.del));
      renderList(el);
    }));
  }

  async function renderBudgets(el) {
    const rows = await listBudgets();
    const box = el.querySelector('[data-x="budgets"]');
    box.innerHTML = '<div class="row wrap">' + rows.map((r) =>
      '<span class="chip">' + esc(r.category) + ' ' + money(r.amount) +
      ' <button class="ghost tiny" data-bdel="' + r.id + '">x</button></span>').join('') + '</div>';
    box.querySelectorAll('[data-bdel]').forEach((b) => b.addEventListener('click', async () => {
      await removeBudget(Number(b.dataset.bdel));
      renderBudgets(el);
    }));
  }

  function render(el) {
    el.innerHTML =
      '<div class="panel narrow">' +
        '<h2>Budget</h2>' +
        '<div class="row between"><p class="muted small" data-x="limits"></p>' +
        '<button class="ghost" data-x="upgrade">Upgrade to Pro ($24.99)</button></div>' +
      '</div>' +
      '<div class="panel narrow add-form">' +
        '<h3>Add transaction</h3>' +
        '<div class="grid2">' +
          '<label><span>Date</span><input data-x="date" type="date" /></label>' +
          '<label><span>Amount</span><input data-x="amount" type="number" step="0.01" placeholder="12.34" /></label>' +
        '</div>' +
        '<div class="grid2">' +
          '<label><span>Description</span><input data-x="desc" placeholder="Grocery store" /></label>' +
          '<label><span>Category</span><select data-x="category">' +
            CATEGORIES.map((c) => '<option>' + c + '</option>').join('') +
          '</select></label>' +
        '</div>' +
        '<div class="grid2">' +
          '<label><span>Type</span><select data-x="type"><option>expense</option><option>income</option></select></label>' +
          '<label class="inline"><input data-x="mock" type="checkbox" /> Use mock (offline test)</label>' +
        '</div>' +
        '<div class="row"><button class="primary" data-x="add">Add</button>' +
        '<button class="ghost" data-x="export">Export CSV</button></div>' +
        '<p class="muted small" data-x="status"></p>' +
      '</div>' +
      '<div class="panel narrow add-form">' +
        '<h3>Import statement</h3>' +
        '<div class="row wrap">' +
          '<label class="file"><span>CSV file</span><input data-x="csv" type="file" accept=".csv,text/csv" /></label>' +
          '<label class="file"><span>PDF page</span><input data-x="pdf" type="file" accept=".pdf,application/pdf" /></label>' +
          '<label class="file"><span>Image</span><input data-x="img" type="file" accept="image/*" /></label>' +
        '</div>' +
        '<p class="muted small">CSV imports line items directly. PDF and image use your own key (read locally, sent only to your provider).</p>' +
        '<p class="muted small" data-x="istatus"></p>' +
      '</div>' +
      '<div class="panel narrow add-form">' +
        '<h3>Budgets</h3>' +
        '<div class="grid2">' +
          '<label><span>Category</span><select data-x="bcat">' + CATEGORIES.map((c) => '<option>' + c + '</option>').join('') + '</select></label>' +
          '<label><span>Monthly budget</span><input data-x="bamt" type="number" step="0.01" placeholder="300" /></label>' +
        '</div>' +
        '<div class="row"><button class="ghost" data-x="bset">Set budget</button>' +
        '<button class="ghost" data-x="review">Review this month</button></div>' +
        '<div class="row wrap" data-x="budgets"></div>' +
        '<p class="muted small" data-x="bstatus"></p>' +
      '</div>' +
      '<div class="panel narrow"><h3>Transactions</h3><div data-x="list"></div></div>';

    const q = (x) => el.querySelector('[data-x="' + x + '"]');
    const upgradeBtn = el.querySelector('[data-x="upgrade"]');
    if (upgradeBtn) upgradeBtn.addEventListener('click', () => ctx.pro && ctx.pro.openCheckout());

    q('add').addEventListener('click', async () => {
      const status = q('status');
      const res = await addTx({
        date: q('date').value || new Date().toISOString().slice(0, 10),
        desc: q('desc').value,
        amount: q('amount').value,
        category: q('category').value,
        type: q('type').value
      }, 'manual');
      if (!res.ok) { status.textContent = res.error; return; }
      q('desc').value = ''; q('amount').value = '';
      status.textContent = 'Transaction added.';
      renderLimits(el);
      renderList(el);
    });

    q('export').addEventListener('click', async () => {
      const n = await exportCsv();
      q('status').textContent = n ? ('Exported ' + n + ' transaction' + (n === 1 ? '' : 's') + '.') : 'No transactions to export.';
    });

    q('csv').addEventListener('change', async () => {
      const file = q('csv').files[0];
      q('istatus').textContent = 'Reading CSV\u2026';
      const text = await file.text();
      const r = await importCsv(text);
      q('istatus').textContent = r.ok ? ('Imported ' + r.added + ' line item' + (r.added === 1 ? '' : 's') + (r.skipped ? ' (' + r.skipped + ' skipped)' : '') + '.') : r.error;
      renderLimits(el);
      renderList(el);
      q('csv').value = '';
    });

    q('pdf').addEventListener('change', async () => {
      const file = q('pdf').files[0];
      q('istatus').textContent = 'Reading PDF page\u2026';
      const r = await readPdfFile(file);
      q('istatus').textContent = r.ok ? ('Recognised ' + r.items.length + ' line item' + (r.items.length === 1 ? '' : 's') + '. Review before saving.') : r.error;
      if (r.ok) {
        for (const it of r.items) await addTx(it, 'vision');
        renderLimits(el);
        renderList(el);
      }
      q('pdf').value = '';
    });

    q('img').addEventListener('change', async () => {
      const file = q('img').files[0];
      q('istatus').textContent = 'Reading image\u2026';
      const r = await readImageFile(file);
      q('istatus').textContent = r.ok ? ('Recognised ' + r.items.length + ' line item' + (r.items.length === 1 ? '' : 's') + '. Review before saving.') : r.error;
      if (r.ok) {
        for (const it of r.items) await addTx(it, 'vision');
        renderLimits(el);
        renderList(el);
      }
      q('img').value = '';
    });

    q('bset').addEventListener('click', async () => {
      const r = await setBudget(q('bcat').value, q('bamt').value);
      q('bstatus').textContent = r.ok ? 'Budget set.' : r.error;
      if (r.ok) { q('bamt').value = ''; renderBudgets(el); }
    });

    q('review').addEventListener('click', async () => {
      q('bstatus').textContent = 'Building review\u2026';
      const n = await exportReview();
      q('bstatus').textContent = n ? 'Review exported as Markdown.' : 'No review to export.';
    });

    renderLimits(el);
    renderList(el);
    renderBudgets(el);
  }

  return {
    CATEGORIES, classify, normalizeItems, parseCsv, summarize, anomalyFlags, buildReview,
    list, addTx, saveTx, removeTx, listBudgets, setBudget, removeBudget,
    importCsv, readImageFile, readPdfFile, exportCsv, exportReview, render
  };
}
