export const TALENT_ATTRIBUTES = Object.freeze({
  spRecovery: 'spRecoveryFlat', hpRecoveryPerSec: 'hpRegen', moveSpeed: 'moveFlat',
  tauntLevel: 'taunt', massLevel: 'massFlat', maxHp: 'hpFlat', atk: 'atkFlat',
  def: 'defFlat', res: 'resFlat', aspd: 'aspd', blockCnt: 'blockCnt',
});

export function operatorTalentMods(talent) {
  return Object.fromEntries(Object.entries(TALENT_ATTRIBUTES)
    .filter(([key]) => Number.isFinite(talent?.[key]) && talent[key] !== 0)
    .map(([key, mod]) => [mod, talent[key]]));
}
