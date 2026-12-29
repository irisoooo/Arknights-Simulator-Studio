import { validateBalancePage } from '../../../shared/level.js';
import { AVAILABLE_IDS, canonicalOperatorId } from './roster.js';

const KEY = 'arksim-balance-pages-v1';
export const DEFAULT_BALANCE_NAME = '默认数值页 · 全部干员';

export function readBalancePages() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { return []; }
  if (!Array.isArray(saved)) return [];
  return saved.filter(page => {
    try { validateBalancePage(page); return true; } catch { return false; }
  });
}

export function saveBalancePage(page) {
  validateBalancePage(page);
  const pages = readBalancePages();
  const index = pages.findIndex(entry => entry.id === page.id);
  if (index < 0) pages.push(page);
  else pages[index] = page;
  localStorage.setItem(KEY, JSON.stringify(pages));
  return pages;
}

export function levelOperatorIds(level) {
  const page = level?.meta.balancePage;
  if (!page) return AVAILABLE_IDS;
  const roster = new Set(page.roster.map(canonicalOperatorId));
  return AVAILABLE_IDS.filter(id => roster.has(id));
}

export function levelBalanceOverrides(level) {
  const page = level?.meta.balancePage;
  if (!page) return {};
  const roster = new Set(levelOperatorIds(level));
  return Object.fromEntries(Object.entries(page.overrides)
    .map(([id, edits]) => [canonicalOperatorId(id), edits])
    .filter(([id]) => roster.has(id)));
}
