/** Expand the exported effect dependencies, including chained projectiles. */
export function appendProjectileEffects(index, projectiles, keys, visited = new Set()) {
  for (const id of projectiles || []) {
    const key = typeof id === 'string' ? id.toLowerCase() : '';
    if (!key || visited.has(key)) continue;
    visited.add(key);
    const entry = index.projectiles?.[key];
    for (const effect of entry?.effects || []) keys.add(effect);
    appendProjectileEffects(index, entry?.projectiles, keys, visited);
  }
}

/** Every effect the extracted unit references, independent of which cues the renderer implements. */
export function indexedUnitEffects(index, unitKey) {
  const unit = index.units?.[unitKey];
  const keys = new Set(unit?.refs || []);
  if (!unit) return keys;
  const entries = [...Object.values(unit.skills || {}), ...Object.values(unit.talents || {}), ...(unit.abilities || [])];
  const visited = new Set();
  appendProjectileEffects(index, unit.projectiles, keys, visited);
  for (const entry of entries) {
    for (const key of entry.effects || []) keys.add(key);
    appendProjectileEffects(index, entry.projectiles, keys, visited);
  }
  return keys;
}
