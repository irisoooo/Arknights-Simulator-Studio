// 材质标识随关卡导出，纹理由本机地图图集提供。
export const LEVEL_SURFACES = Object.freeze({
  concrete: '混凝土',
  concreteStripe: '警示条纹',
  hatch: '检修盖板',
  lift: '升降标记',
  slats: '通风格栅',
  mech: '机械盖板',
  steel: '钢板',
  plateS: '金框平台',
  concreteRailTL: '转角护栏',
  concreteRailT: '横向护栏',
  concreteRailL: '纵向护栏',
  concreteArrow: '引导箭头',
  concreteRed: '红色警戒',
  ringHatch: '环形舱门',
  plateL: '平台左端',
  plateM: '平台中段',
  plateR: '平台右端',
  padReinf: '增援区',
  padEquip: '装备区',
  deckMarker: '甲板标线',
  crossPlate: '加强钢板',
  bulkhead: '装甲板',
  insetPanel: '嵌入面板',
  redChevron: '红色导向',
  evacPanel: '疏散标识',
  desertMosaic: '沙地花砖',
  desertWornMosaic: '磨损花砖',
  desertStone: '白石板',
  desertPlanks: '旧木板',
  desertSand: '砂地',
  desertRoad: '砂石路',
  desertRock: '风化岩',
  desertMoss: '苔石',
  desertClay: '陶石平台',
  desertArrow: '砂地道标',
});

const surfaceGroups = {
  r: ['concrete', 'concreteStripe', 'steel', 'concreteArrow', 'deckMarker', 'crossPlate', 'desertMosaic', 'desertWornMosaic', 'desertPlanks', 'desertSand'],
  f: ['concrete', 'concreteRed', 'slats', 'lift', 'padReinf', 'padEquip', 'steel', 'desertSand', 'desertRoad'],
  h: ['plateS', 'plateL', 'plateM', 'plateR', 'crossPlate', 'insetPanel', 'desertStone', 'desertClay'],
  X: ['hatch', 'mech', 'slats', 'concreteRailTL', 'concreteRailT', 'concreteRailL', 'bulkhead', 'insetPanel', 'desertRock', 'desertMoss'],
  S: ['concreteArrow', 'concreteRed', 'redChevron', 'evacPanel', 'desertArrow'],
  F: ['lift', 'concreteArrow', 'redChevron', 'desertArrow'],
  E: ['ringHatch', 'padReinf', 'evacPanel', 'desertArrow'],
};

export const surfacesForTerrain = glyph => surfaceGroups[glyph] ?? [];
export const tileArtKey = (r, c) => `${r},${c}`;
export function tileSurface(stage, r, c) {
  const id = stage?.art?.[tileArtKey(r, c)];
  return typeof id === 'string' && Object.hasOwn(LEVEL_SURFACES, id) ? id : null;
}
