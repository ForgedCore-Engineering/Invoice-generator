/* Financial charts use the same integer-pesewa monthly totals as the activity table. */
(function () {
  'use strict';
  function monthSeries(raw, range) {
    const keys = Object.keys(raw).filter(k => /^\d{4}-(0[1-9]|1[0-2])$/.test(k)).sort();
    if (!keys.length) return [];
    const ordinal = k => Number(k.slice(0, 4)) * 12 + Number(k.slice(5)) - 1;
    const end = ordinal(keys[keys.length - 1]);
    const start = range === 'all' ? ordinal(keys[0]) : end - Number(range) + 1;
    const result = [];
    for (let i = start; i <= end; i++) {
      const key = Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
      const row = raw[key] || { received: 0, expenses: 0 };
      result.push({ month: key, received: row.received, expenses: row.expenses, net: row.received - row.expenses });
    }
    return result;
  }
  function change(current, previous) {
    if (previous === null) return 'No prior recorded month to compare';
    const diff = current - previous;
    if (!diff) return '→ No change from previous month';
    const direction = diff > 0 ? '↑ Increase' : '↓ Decrease';
    return direction + ' of ' + money(Math.abs(diff)) + (previous === 0 ? ' · from zero' : ' (' + (Math.abs(diff) / Math.abs(previous) * 100).toFixed(1) + '%)');
  }
  function money(cents) { return 'GH₵ ' + (cents / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  if (typeof module !== 'undefined' && module.exports) module.exports = { monthSeries, change };
  if (typeof document === 'undefined') return;

  const toggle = document.getElementById('acct-overview-toggle');
  if (toggle) {
    const panel = document.getElementById('acct-overview-panel');
    function setOpen(open) {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.querySelector('.acct-toggle-label').textContent = open ? 'Hide summary' : 'Show summary';
    }
    try { setOpen(localStorage.getItem('fc-accounting-overview') !== 'closed'); } catch (_) { setOpen(true); }
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      setOpen(open);
      try { localStorage.setItem('fc-accounting-overview', open ? 'open' : 'closed'); } catch (_) {}
    });
  }

  document.querySelectorAll('.acct-table table').forEach((table, index) => {
    const wrap = table.closest('.acct-table');
    const headers = Array.from(table.querySelectorAll('thead th'), th => th.textContent.trim());
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    rows.forEach(row => Array.from(row.cells).forEach((cell, i) => { cell.dataset.label = headers[i] || ''; }));
    const title = table.closest('.card')?.querySelector('.card-title')?.textContent.trim() || 'Register';
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', title + ' table');
    const tools = document.createElement('div'); tools.className = 'acct-table-tools';
    const label = document.createElement('label'); label.textContent = 'Search ' + title.toLowerCase();
    const input = document.createElement('input'); input.type = 'search'; input.className = 'acct-search'; input.id = 'acct-table-search-' + index;
    input.placeholder = 'Search any column…'; label.append(input);
    const clear = document.createElement('button'); clear.type = 'button'; clear.className = 'btn btn-s'; clear.textContent = 'Clear';
    const count = document.createElement('p'); count.className = 'acct-note'; count.setAttribute('role', 'status'); count.id = input.id + '-count';
    input.setAttribute('aria-describedby', count.id);
    const empty = document.createElement('p'); empty.className = 'acct-no-results'; empty.hidden = true;
    empty.textContent = 'No matching records. Try another search or clear the filter.';
    tools.append(label, clear, count); wrap.before(tools); wrap.after(empty);
    const normalize = text => text.toLocaleLowerCase().replace(/(?<=\d),(?=\d)/g, '').replace(/\s+/g, ' ').trim();
    const searchText = rows.map(row => normalize(row.textContent));
    function filter() {
      const terms = normalize(input.value).split(' ').filter(Boolean);
      let n = 0;
      rows.forEach((row, i) => { row.hidden = !terms.every(term => searchText[i].includes(term)); if (!row.hidden) n++; });
      count.textContent = n + ' of ' + rows.length + ' records' + (terms.length ? ' match · totals and exports remain unchanged' : '');
      empty.hidden = n > 0 || rows.length === 0; clear.disabled = input.value.length === 0;
    }
    input.addEventListener('input', filter);
    clear.addEventListener('click', () => { input.value = ''; filter(); input.focus(); });
    filter();
  });

  const dataNode = document.getElementById('acct-month-data');
  if (!dataNode) return;
  const raw = JSON.parse(dataNode.textContent);
  const range = document.getElementById('acct-chart-range');
  const ns = 'http://www.w3.org/2000/svg';
  function element(tag, attrs = {}, text) {
    const node = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function monthLabel(key) { return new Date(key + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }); }
  function chart(id, rows, kind) {
    const host = document.getElementById(id); host.replaceChildren();
    if (!rows.length) { const p = document.createElement('p'); p.className = 'acct-note'; p.textContent = 'No dated activity yet. Add dates to income and expenses to see trends.'; host.append(p); return; }
    // Horizontal scrolling keeps long histories legible without compressing every month.
    const width = Math.max(300, host.clientWidth, rows.length > 12 ? rows.length * 36 + 100 : 0), height = 270, left = 70, right = 18, top = 20, bottom = 42;
    const svg = element('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-labelledby': id + '-title' });
    svg.append(element('title', { id: id + '-title' }, (kind === 'bars' ? 'Received and expenses' : kind === 'net' ? 'Monthly net movement' : 'Cumulative net movement') + ', ' + monthLabel(rows[0].month) + ' to ' + monthLabel(rows.at(-1).month) + '. Exact monthly values are in the Monthly cash activity table.'));
    if (rows.length > 12) { svg.style.minWidth = width + 'px'; host.style.overflowX = 'auto'; } else { host.style.overflowX = ''; }
    let total = 0;
    const values = rows.map(r => kind === 'bars' ? [r.received, r.expenses] : [kind === 'net' ? r.net : (total += r.net)]);
    const flat = values.flat();
    const min = Math.min(0, ...flat), max = Math.max(100, ...flat), span = max - min;
    const y = v => top + (max - v) / span * (height - top - bottom);
    const step = (width - left - right) / rows.length;
    const x = i => left + (i + 0.5) * step;
    for (let i = 0; i <= 4; i++) {
      const value = min + span * i / 4;
      svg.append(element('line', { x1: left, x2: width - right, y1: y(value), y2: y(value), class: 'grid' }));
      svg.append(element('text', { x: left - 8, y: y(value) + 4, 'text-anchor': 'end' }, (value / 100).toLocaleString('en', { notation: 'compact', maximumFractionDigits: 1 })));
    }
    svg.append(element('text', { x: 4, y: 12 }, 'GH₵'));
    svg.append(element('line', { x1: left, x2: width - right, y1: y(0), y2: y(0), class: 'zero' }));
    if (kind !== 'bars') svg.append(element('polyline', { points: values.map((v, i) => `${x(i)},${y(v[0])}`).join(' '), fill: 'none', stroke: 'var(--acc)', 'stroke-width': 2.5 }));
    rows.forEach((row, i) => {
      if (i % Math.ceil(rows.length / Math.max(2, Math.floor((width - left - right) / 72))) === 0) svg.append(element('text', { x: x(i), y: height - 12, 'text-anchor': 'middle' }, monthLabel(row.month)));
      values[i].forEach((v, j) => {
        const description = row.month + ' · ' + (kind === 'bars' ? (j === 0 ? 'Received' : 'Expenses') : kind === 'net' ? 'Net' : 'Cumulative net') + ': ' + money(v);
        const mark = kind === 'bars'
          ? element('rect', { x: x(i) + (j - 1) * step * .32, y: y(v), width: step * .29, height: Math.max(0, y(0) - y(v)), rx: 2, fill: j === 0 ? 'var(--green)' : 'var(--blue)' })
          : element('circle', { cx: x(i), cy: y(v), r: 3.5, fill: v < 0 ? 'var(--red)' : 'var(--green)' });
        mark.setAttribute('tabindex', '0'); mark.setAttribute('aria-label', description); mark.append(element('title', {}, description)); svg.append(mark);
      });
    });
    host.append(svg);
  }
  function render() {
    const rows = monthSeries(raw, range.value);
    const cards = document.getElementById('acct-trend-cards'); cards.replaceChildren();
    if (rows.length) {
      const last = rows.at(-1), previous = rows.at(-2);
      // Do not invent a comparison before the first recorded month.
      const firstRecorded = Object.keys(raw).sort()[0];
      const hasPrevious = previous && previous.month >= firstRecorded;
      [['received', 'Received', true], ['expenses', 'Expenses', false], ['net', 'Net movement', true]].forEach(([key, label, risingIsGood]) => {
        const card = document.createElement('article'); card.className = 'acct-trend-card';
        const title = document.createElement('h3'); title.textContent = label + ' · ' + monthLabel(last.month);
        const value = document.createElement('strong'); value.textContent = money(last[key]);
        const trend = document.createElement('p'); trend.textContent = change(last[key], hasPrevious ? previous[key] : null);
        if (hasPrevious && last[key] !== previous[key]) trend.className = (last[key] > previous[key]) === risingIsGood ? 'positive' : 'negative';
        const note = document.createElement('p'); note.textContent = hasPrevious ? 'Compared with ' + monthLabel(previous.month) : 'Comparison needs a prior month';
        card.append(title, value, trend, note); cards.append(card);
      });
    }
    chart('acct-income-chart', rows, 'bars'); chart('acct-net-chart', rows, 'net'); chart('acct-cumulative-chart', rows, 'cumulative');
    document.getElementById('acct-chart-caption').textContent = rows.length ? monthLabel(rows[0].month) + ' – ' + monthLabel(rows.at(-1).month) + ' · Period received: ' + money(rows.reduce((s, r) => s + r.received, 0)) + ' · Period expenses: ' + money(rows.reduce((s, r) => s + r.expenses, 0)) : 'Financial totals remain available above, including undated records.';
  }
  range.addEventListener('change', render);
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 120); });
  render();
})();
