import { ensureInstalled, KITS, STATS_ONLY } from '/sim/content/enemies.js';
import { ROGUE6_KITS, ROGUE6_STATS_ONLY } from '/sim/content/enemies/rogue6.js';
import { BOSS_KITS, install as installBosses } from '/sim/content/bosses.js';
const custom=new Set([...Object.keys(ROGUE6_KITS),...Object.keys(ROGUE6_STATS_ONLY),'enemy_10150_nsheat','enemy_10150_nsheat_2',
  // The local drone kit supplies a timed cast, projectile and spent model.
  'enemy_1040_bombd']);
export function usesLocalEnemy(raw,incomplete=false) {
  const key=raw.effectRef ?? raw.key;
  return custom.has(key) || (incomplete && (Object.hasOwn(KITS,key) || Object.hasOwn(STATS_ONLY,key) || Object.hasOwn(BOSS_KITS,key)));
}
// Native abilities consume their own cooldown via context.use(), outside the operator event stream.
// Wrap the battle's hook table only. Local enemy kits already emit their own cast events.
export function observeEnemyCasts(behaviors, content, meta, emit) {
  const result = {};
  for (const [key, hooks] of Object.entries(behaviors)) {
    const wrapped = result[key] = { ...hooks };
    for (const [name, hook] of Object.entries(hooks)) {
      if (typeof hook !== 'function') continue;
      wrapped[name] = function(ctx, ...args) {
        const owner = ctx.self, skills = meta.enemies[owner.key]?.raw.skills;
        const slot = skills?.findIndex(s => s.prefabKey === key) ?? -1;
        // Some talents share the skill's key. Only its own context can open a skill window.
        if (slot < 0 || !content.enemies[owner.key]?.skills?.some(s => s.key === key && s.bb === ctx.bb)) {
          return hook.call(hooks, ctx, ...args);
        }
        const wasOn = ctx.state.get('on'), use = ctx.use;
        let used = false;
        ctx.use = () => { used = true; return use(); };
        const value = hook.call(hooks, ctx, ...args);
        // Sustained abilities can consume the cooldown when the field closes.
        if (!wasOn && (used || ctx.state.get('on'))) emit(owner, slot, Math.max(0, Number(ctx.bb?.duration) || 0));
        return value;
      };
    }
  }
  return result;
}

export function installLocalEnemies(b) {
  // Native enemies never receive a second set of local ability handlers.
  ensureInstalled(b,{accept:enemy=>!!enemy.mem.siLocalEnemy});
  installBosses(b,{accept:enemy=>!!enemy.mem.siLocalEnemy});
}
