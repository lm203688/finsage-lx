/* Factory module: csv-export — CSV/JSON export + download.
   Standard interface: MODULE.init(ctx) attaches ctx.csvExport and returns the api. */
export const MODULE = {
  id: 'csv-export',
  title: 'Export',
  order: 50,
  async init(ctx) {
    const api = makeCsvExport(ctx.config.export, ctx);
    ctx.csvExport = api;
    return api;
  },
  render(el) {
    el.innerHTML =
      '<div class="panel narrow"><h2>Export</h2>' +
      '<p class="muted small">Export your data for backup or use in another app. CSV columns: ' +
      (el.__cfg && el.__cfg.columns ? el.__cfg.columns.join(',') : '') + '.</p>' +
      '<div class="row"><button class="primary" data-x="csv">Export CSV</button>' +
      '<button class="ghost" data-x="json">Export JSON</button></div>' +
      '<p class="muted small" data-x="note"></p></div>';
    el.querySelector('[data-x="csv"]').addEventListener('click', () => el.__api.downloadCSV());
    el.querySelector('[data-x="json"]').addEventListener('click', () => el.__api.downloadJSON());
  }
};

/* Generic CSV/JSON export. config = { columns: [...], rows: async () => [[...]], fileName, jsonFileName } */
export function makeCsvExport(config, ctx) {
  const cfg = config || {};
  function esc(v) {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  async function loadRows() {
    if (typeof cfg.rows === 'function') return cfg.rows();
    if (cfg.source && ctx && ctx.db) return ctx.db.getAll(cfg.source);
    return cfg.rows || [];
  }
  async function toCSV() {
    const rows = await loadRows();
    const lines = [(cfg.columns || []).map(esc).join(',')];
    for (const r of rows) {
      if (Array.isArray(r)) lines.push(r.map(esc).join(','));
      else lines.push((cfg.columns || []).map((c) => esc(r[c])).join(','));
    }
    return lines.join('\r\n');
  }
  async function toJSON() {
    return JSON.stringify(await loadRows(), null, 2);
  }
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
  async function downloadCSV() { download(cfg.fileName || 'export.csv', await toCSV(), 'text/csv'); }
  async function downloadJSON() { download(cfg.jsonFileName || 'export.json', await toJSON(), 'application/json'); }
  return { toCSV, toJSON, downloadCSV, downloadJSON };
}
