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
});

export const tileArtKey = (r, c) => `${r},${c}`;
export function tileSurface(stage, r, c) {
  const id = stage?.art?.[tileArtKey(r, c)];
  return typeof id === 'string' && Object.hasOwn(LEVEL_SURFACES, id) ? id : null;
}
