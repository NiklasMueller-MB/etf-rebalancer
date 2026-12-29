// The "current vs. target" table of step 3, optionally grouped by risk class and category.

import { byId, setHTML, escHtml } from './dom.js';
import { getActivePortfolio } from './state.js';

// display preference only, so it is kept apart from the portfolio data
const VIEW_KEY = 'etf_reb_view';

let view = loadView();
let lastData = null;

function loadView() {
  const defaults = { risk: false, category: true, collapsed: [] };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(VIEW_KEY)) };
  } catch {
    return defaults;
  }
}

function saveView() {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    // storage unavailable: the choice lasts until reload
  }
}

function money(n, digits = 0) {
  return '€' + n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function pct(n) {
  return n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function sumOf(items) {
  const total = { cur: 0, tgt: 0, value: 0, target: 0, dr: 0 };
  items.forEach(x => Object.keys(total).forEach(key => (total[key] += x[key])));
  return total;
}

// Turns a flat list into a tree of groups, one level per grouping.
function buildTree(items, groupings, path = '') {
  if (!groupings.length) return items;
  const [groupBy, ...rest] = groupings;
  const groups = new Map();
  items.forEach(x => {
    const name = groupBy(x.e);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(x);
  });
  return [...groups].map(([name, members]) => {
    const key = `${path}/${name}`;
    return { name, key, ...sumOf(members), children: buildTree(members, rest, key) };
  });
}

// the largest difference in the tree, so that bars of all levels share one scale
function largestDrift(nodes) {
  return Math.max(0, ...nodes.map(n => Math.max(Math.abs(n.dr), n.children ? largestDrift(n.children) : 0)));
}

// the value, target, difference and bar cells are the same for groups and assets
function figureCells({ cur, tgt, value, target, dr }, scale) {
  const state = Math.abs(dr) < 0.5 ? 'ok' : dr > 0 ? 'over' : 'under';
  const diff = value - target;
  const sign = Math.round(diff) > 0 ? '+' : Math.round(diff) < 0 ? '−' : '';
  const note = state === 'ok' ? 'on target' : `${dr > 0 ? '+' : '−'}${pct(Math.abs(dr))} pp ${state}`;
  return `
    <td class="num" data-sort="${value}"><div class="amt">${money(value)}</div><div class="sub">${pct(cur)} %</div></td>
    <td class="num hs" data-sort="${target}"><div>${money(target)}</div><div class="sub">${pct(tgt)} %</div></td>
    <td class="num ${state}" data-sort="${diff}"><div class="amt">${sign}${money(Math.abs(diff))}</div><div class="sub">${note}</div></td>
    <td class="dvc"><div class="dv"><div class="dv-f ${state}" style="width:${(Math.abs(dr) / scale) * 50}%"></div></div></td>`;
}

function rowsHtml(nodes, ctx, level = 0, hidden = false) {
  return nodes
    .map(node => {
      const attrs = `data-level="${level}"${hidden ? ' hidden' : ''}`;
      if (node.children) {
        const open = !view.collapsed.includes(node.key);
        return `<tr class="grp" ${attrs} data-key="${escHtml(node.key)}">
          <td><button type="button" class="gt" aria-expanded="${open}"><span class="chev" aria-hidden="true"></span><span class="gn">${escHtml(node.name)}</span></button></td>
          ${figureCells(node, ctx.scale)}</tr>` + rowsHtml(node.children, ctx, level + 1, hidden || !open);
      }
      const { e } = node;
      const price = e.rf && !e.ticker ? 0 : ctx.pr[e.id];
      const info = [
        view.category ? '' : escHtml(e.cat || ''),
        price > 0 ? money(price, 2) : ''
      ].filter(Boolean).join(' · ');
      return `<tr ${attrs}><td><span class="an">${escHtml(e.name)}</span><div class="sub">${info}</div></td>${figureCells(node, ctx.scale)}</tr>`;
    })
    .join('');
}

function draw() {
  if (!lastData) return;
  const { items, pr } = lastData;
  const riskyOnly = !!getActivePortfolio().riskyOnly;

  const risk = byId('group-risk');
  if (risk) {
    risk.checked = view.risk;
    // with the risk-free assets excluded there is only one risk class
    risk.parentElement.hidden = riskyOnly;
  }
  const category = byId('group-category');
  if (category) category.checked = view.category;

  const groupings = [];
  if (view.risk && !riskyOnly) groupings.push(e => (e.rf ? 'Risk-free' : 'Risky'));
  if (view.category) groupings.push(e => e.cat || 'No category');

  const tree = buildTree(items, groupings);
  // below 5 pp bars stay short
  const scale = Math.max(5, largestDrift(tree));
  setHTML('ab', rowsHtml(tree, { pr, scale }));
}

// Current volume vs. target volume per asset. Targets are shares of today's
// value, so the differences add up to zero and do not depend on the investment.
export function renderAllocationTable(ord, etfs, ist, tot, sol, ft, pr) {
  const items = ord.map(e => {
    const i = etfs.indexOf(e);
    const cur = tot > 0 ? (ist[i] / tot) * 100 : 0;
    const tgt = ft > 0 ? (sol[i] / ft) * 100 : 0;
    return { e, cur, tgt, value: ist[i], target: (tgt / 100) * tot, dr: cur - tgt };
  });
  lastData = { items, pr };
  draw();
}

export function initAllocationTable() {
  [['group-risk', 'risk'], ['group-category', 'category']].forEach(([id, key]) => {
    byId(id)?.addEventListener('change', ev => {
      view = { ...view, [key]: ev.target.checked };
      saveView();
      draw();
    });
  });

  // a click anywhere on a group row folds or unfolds it
  byId('ab')?.addEventListener('click', ev => {
    const key = ev.target.closest('tr.grp')?.dataset.key;
    if (key === undefined) return;
    const collapsed = view.collapsed.includes(key)
      ? view.collapsed.filter(k => k !== key)
      : [...view.collapsed, key];
    view = { ...view, collapsed };
    saveView();
    draw();
    // the rows were rebuilt; give the keyboard focus back to the same group
    [...byId('ab').querySelectorAll('tr.grp')]
      .find(row => row.dataset.key === key)
      ?.querySelector('button')
      .focus();
  });
}
