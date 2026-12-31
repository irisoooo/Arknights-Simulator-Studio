import { FxWiring } from '../../public/js/render/vfx/wiring.js';
import { indexedUnitEffects } from '../../public/js/render/vfx/assetRefs.js';
import { planFor, planKeys, unitKeyOf } from '../../public/js/render/vfx/skills.js';
import { sourceHitEffects } from '../../public/js/render/vfx/skillfx.js';
import { bindable, bindingKeys, talentBindings } from '../../public/js/render/vfx/talents.js';

const ordered = values => [...new Set(values)].sort();

function group(rows, keyOf) {
  const totals = {};
  for (const row of rows) {
    const key = keyOf(row);
    totals[key] = (totals[key] || 0) + 1;
  }
  return totals;
}

/** Static coverage in the installed client index. Rendering is verified separately. */
export function auditFxCoverage(index, roster, installed, prefabs) {
  const records = new Map(roster.map(record => [record.chessId, record]));
  const wiring = new FxWiring({ lib: { has: key => installed.has(key) } }, {
    record: info => records.get(info.defId),
    unitKey: info => [info.spine, records.get(info.defId)?.charId, info.defId],
  });
  wiring.idx = index;

  const operators = roster.map(record => {
    const unit = unitKeyOf(index, [record.spine, record.charId, record.chessId]);
    const refs = ordered(indexedUnitEffects(index, unit));
    const wired = new Set();
    const slots = (record.skills || []).map((skill, pos) => {
      const info = { side: 'ally', kind: 'op', defId: record.chessId, spine: record.spine || record.charId,
        skillIndex: skill.index ?? pos, moduleId: record.module?.id };
      const result = planFor(index, { info, rec: record, unitKey: unit });
      const preload = wiring.keysFor([{ info }], false);
      for (const key of preload) wired.add(key);
      const node = index.units[unit];
      const authored = node?.skills?.[result.skillId] || index.skills?.[result.skillId];
      const path = new Set(node ? wiring.paths.skillKeys({ info }, node) : []);
      const sourceHits = new Set(sourceHitEffects(result.plan).map(e => e.key));
      const gaps = (result.plan?.unmapped || []).filter(use => use.reason !== 'bound' &&
        !(use.reason === 'path' && path.has(use.key)) &&
        !(['channel-hit', 'hit-no-attack'].includes(use.reason) && sourceHits.has(use.key)));
      const talents = talentBindings(index, unit, { info, rec: record }).map(binding => {
        const check = bindable(binding);
        return { id: binding.id, node: binding.node, when: binding.when, plan: check, effects: bindingKeys(binding) };
      });
      return { slot: info.skillIndex, skill: skill.skillId, resolved: result.skillId, indexIssue: result.reason,
        authored: authored?.effects || [],
        usage: (authored?.uses || []).map(use => ({ effects: use.keys, directional: use.slots, role: use.role,
          from: use.from, node: use.node, event: use.event ?? use.startEvent, action: use.action, target: use.on, buff: use.buff, life: use.life })),
        mode: result.plan?.modeName ?? null, modeConflict: result.plan?.modeConflict ?? null,
        plan: result.plan ? planKeys(result.plan) : [], preload, gaps, talents, targetCues: ordered(sourceHits) };
    });
    if (!slots.length) {
      const info = { side: 'ally', kind: 'op', defId: record.chessId, spine: record.spine || record.charId };
      for (const key of wiring.keysFor([{ info }], false)) wired.add(key);
    }
    return { id: record.chessId, name: record.name, unit, refs, preload: ordered(wired),
      additionalRefs: refs.filter(key => installed.has(key) && !wired.has(key)), slots };
  });

  const units = Object.keys(index.units).map(id => {
    const refs = ordered(indexedUnitEffects(index, id));
    return { id, kind: index.units[id].kind, refs, absent: refs.filter(key => !installed.has(key)) };
  });
  const projectiles = Object.entries(index.projectiles).map(([id, entry]) => ({
    id, effects: entry.effects || [], projectiles: entry.projectiles || [],
    absent: (entry.effects || []).filter(key => !installed.has(key)),
  }));
  const catalog = [...installed].sort().map(key => ({ key, ...prefabs.get(key) }));
  const slots = operators.flatMap(op => op.slots);
  const gaps = slots.flatMap(slot => slot.gaps);

  return {
    summary: {
      operators: operators.length, operatorsWithoutUnit: operators.filter(op => !op.unit).length,
      skillSlots: slots.length, skillSlotsWithoutPlan: slots.filter(slot => slot.indexIssue).length,
      inferredModeConflicts: slots.filter(slot => slot.modeConflict).length,
      skillCueGaps: group(gaps, gap => gap.reason),
      indexedUnits: units.length, indexedProjectiles: projectiles.length, installedPrefabs: catalog.length,
      uniqueAdditionalRefs: new Set(operators.flatMap(op => op.additionalRefs)).size,
      operatorsWithAdditionalRefs: operators.filter(op => op.additionalRefs.length).length,
      indexedRefsWithoutPrefab: new Set([...units, ...projectiles].flatMap(entry => entry.absent)).size,
    },
    operators, units, projectiles, catalog,
  };
}
