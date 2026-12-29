import { MAX_SQUAD } from '../../sandbox/js/state.js';
import { canonicalOperatorId, isAvailable } from '../../sandbox/js/roster.js';
const KEY = 'arksim-player-teams-v1';
export const TEAM_SLOT_COUNT = 4;
export function cleanTeam(team = {}) {
  if (!team || typeof team !== 'object') team = {};
  return { name: String(team.name || '出战编队').slice(0, 24),
    ids: [...new Set((Array.isArray(team.ids) ? team.ids : []).map(canonicalOperatorId))].filter(isAvailable).slice(0, MAX_SQUAD),
    skills: { ...(team.skills || {}) }, modules: { ...(team.modules || {}) } };
}
const storageKey = scope => scope ? KEY + ':' + scope : KEY;
function storedTeams(scope) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(scope)));
    return Array.isArray(saved) ? saved : null;
  } catch { return null; }
}
export function readTeams(scope) {
  const saved = storedTeams(scope) || (scope && storedTeams());
  return Array.from({ length: TEAM_SLOT_COUNT }, (_, i) => cleanTeam(saved?.[i] || { name: `编队 ${i + 1}` }));
}
export function writeTeam(index, team, scope) {
  const teams = readTeams(scope);
  if (!Number.isInteger(index) || index < 0 || index >= teams.length) return teams;
  teams[index] = cleanTeam(team);
  const previousSlots = storedTeams(scope)?.slice(TEAM_SLOT_COUNT) || [];
  localStorage.setItem(storageKey(scope), JSON.stringify([...teams, ...previousSlots]));
  return teams;
}
