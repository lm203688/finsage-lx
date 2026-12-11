/* Factory module: stats — metric cards + optional breakdown table.
   Standard interface: MODULE.init(ctx) attaches ctx.stats and returns the api. */
export const MODULE = {
  id: 'stats',
  title: 'Stats',
  order: 40,
  async init(ctx) {
    const api = makeStats(ctx.config.stats, ctx);
    ctx.stats = api;
    return api;
  },
  render(el) {
    el.innerHTML =
      '<div class="panel narrow"><h2>Stats</h2>' +
      '<div class="cards" data-x="cards"></div>' +
      '<div data-x="table"></div></div>';
    el.querySelector('[data-x="cards"]').dataset.cfg = JSON.stringify(el.__cfg || {});
    const api = el.__api;
    api.render(el);
  }
};

/* Generic stats. config = { title, metrics: [{key,label,compute(rows)}], table?: {title,columns,rows(rows)} } */
export function makeStats(config, ctx) {
  const cfg = config || {};
  let rows = [];
  async function load() {
    if (typeof cfg.rows === 'function') rows = await cfg.rows();
    else if (cfg.source && ctx && ctx.db) rows = await ctx.db.getAll(cfg.source);
    else rows = cfg.rows || [];
    return rows;
  }
  function compute() {
    return (cfg.metrics || []).map((m) => {
      let value;
      if (typeof m.compute === 'function') value = m.compute(rows);
      else if (m.op === 'sum') value = rows.reduce((a, r) => a + (Number(r[m.field || 'amount']) || 0), 0);
      else if (m.op === 'count') value = rows.length;
      else if (m.op === 'avg') {
        const f = m.field || 'amount';
        const vals = rows.map((r) => Number(r[f])).filter((x) => isFinite(x) && x > 0);
        value = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0;
      }
      else if (m.op === 'due') {
        const f = m.field || 'due';
        const now = Date.now();
        value = rows.filter((r) => r[f] && new Date(r[f]).getTime() <= now).length;
      }
      else value = m.compute;
      return { key: m.key, label: m.label, value };
    });
  }
  function tableRows(t) {
    if (typeof t.rows === 'function') return t.rows(rows);
    if (t.rows === 'cat' && t.groupBy) {
      const map = {};
      for (const r of rows) {
        const k = r[t.groupBy] || 'Other';
        map[k] = map[k] || { count: 0, total: 0 };
        map[k].count += 1;
        map[k].total += Number(r[t.sumField || 'amount']) || 0;
      }
      return Object.keys(map).map((k) => [k, map[k].count, map[k].total]);
    }
    return t.rows || [];
  }
  function render(el) {
    load().then(() => {
      const cards = el.querySelector('[data-x="cards"]');
      if (cards) {
        cards.innerHTML = compute().map((m) =>
          '<div class="card"><div class="card-label">' + m.label + '</div><div class="card-value">' + m.value + '</div></div>'
        ).join('');
      }
      const tbl = el.querySelector('[data-x="table"]');
      if (tbl && cfg.table) {
        const t = cfg.table;
        const trows = tableRows(t);
        tbl.innerHTML = '<h3>' + t.title + '</h3><table class="mini"><thead><tr>' +
          t.columns.map((c) => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>' +
          trows.map((r) => '<tr>' + r.map((v) => '<td>' + v + '</td>').join('') + '</tr>').join('') +
          '</tbody></table>';
      }
    });
  }
  return { load, compute, render };
}
