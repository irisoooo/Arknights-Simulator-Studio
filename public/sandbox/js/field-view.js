import { withTimeout } from '../../js/render/app/host.js';
import { unitInfo } from '/sim/snapshot.js';
import { data } from "../../js/data.js";
import { createFieldView } from "../../js/render/app.js";
import { audio } from "../../js/audio.js";
import { ROWS, COLS, stageBounds } from './battlefield.js';
import { createBattleFeedback } from './battle-feedback.js';
import { session } from './session.js';

export let view = null;
let generation = 0;
/** 渲染投影用的单位列表来源（由 rebuildField 设为会话门面的取值函数）。 */
let source = null;
let incoming = [];

export function warmEnemyAssets(key, urgent = true) {
  const def = key && session.content()?.getEnemy(key);
  if (def) void warmBattleUnitAssets({ kind: 'enemy', side: 'enemy', defId: key, spine: def.spine || key }, urgent);
}

function prepareWave(at) {
  while (incoming.length && incoming.at(-1).time <= at + 5) warmEnemyAssets(incoming.pop().key, false);
}

let feedback = null, cameraRect = null, focusKey = null;
const BATTLE_ZOOM = 1.16;

export function setSelectionFocus(unit, deploying = false) {
  if (!view || !cameraRect) return;
  const key = `${innerWidth}:${innerHeight}:${unit?.tileR}:${unit?.tileC}:${deploying}`;
  if (focusKey === key) return;
  focusKey = key;
  const box = document.getElementById('hud-canvas').getBoundingClientRect();
  const sideView = deploying || !!unit;
  const focusTile = unit ? {
    row: unit.tileR, col: unit.tileC,
    panelWidth: document.querySelector('.hud__detail').getBoundingClientRect().width,
  } : undefined;
  view.setCamera('normal', {
    rect: cameraRect, fit: true, zoom: sideView ? 1.10 : BATTLE_ZOOM, fitRoll: 0,
    tilt: sideView ? 31 : 30, yaw: sideView ? -10 : 0, roll: sideView ? -14 : 0,
    offsetX: sideView ? Math.min(140, box.width * .055) : 0,
    focusTile, rightInset: sideView ? 24 : 0, padding: camPadding('normal', box), ms: 220,
  });
}

export function paintBattleFeedback(now) { feedback?.paint(now); }
export function displayedDp() { return feedback ? feedback.displayedDp() : session.cost(); }

/**
 * 攻击前摇的提前量（游戏秒）。引擎在 atkCd 归零的那一帧就把伤害结算掉，动画要在这之前起手，
 * 刀锋扫到目标的那一瞬才会正好压上伤害数字。插值缓冲为了跟手只留 0.034 秒，靠它做未来事件预读
 * 来不及；本地战斗的倒计时本身是可见的，所以这里直接读一次，按仿真帧提前起手。
 */
const WIND_LEAD = 0.28;

/** Ask the renderer to start every imminent attack's clip now. The actor ignores repeats. */
function windUpAttacks() {
  if (!view || !source) return;
  const views = view.debug?.views;
  if (!views) return;
  for (const u of source.units) {
    // 敌人也在这个列表里（spawns.js 两边都推），它们的挥击由引擎自己的 wind 提前量管，这里只管我方。
    if (!u.alive || !u.canAct || u.side === 'enemy') continue;
    const cd = u.atkCd;
    if (!(cd > 0 && cd <= WIND_LEAD)) continue;
    const v = views.get(u.id);
    if (v && !v.destroyed && typeof v.windUp === 'function') v.windUp(cd, 'atk');
  }
}

function camPadding(kind, sz) {
  return { top: Math.min(96, sz.height * 0.10), bottom: Math.min(148, sz.height * 0.15),
    left: Math.min(92, sz.width * 0.055), right: Math.min(104, sz.width * 0.06) };
}

export async function rebuildField({ canvas, assets, level, spawns = [], stage, settings, onTileClick, onPieceClick }) {
  const seq = ++generation;
  feedback?.destroy(); feedback = null; focusKey = null;
  if (view) { try { view.destroy(); } catch { /* ignore */ } view = null; }
  const next = await createFieldView(canvas, { data, assets, board: '3d', battleDepth: true, padding: camPadding, audio,
    playbackTime: () => session.driver()?.presentationTime ?? session.time(),
    // redeployRing: false —— 单机关卡没有卫戍协议那套自动再部署，被击倒的单位不画「还有个几秒回来」的绿圈
    settings: { quality: 'high', damageNumbers: true, officialFx: 'auto', ...settings, redeployRing: false, tierChips: false, operatorGroundRing: true, operatorStance: true } });
  if (seq !== generation) { try { next.destroy(); } catch { /* ignore */ } return false; }
  view = next;
  // 沙盒里敌人不参与点选：敌人大立绘盖在干员上，点谁都先命中干员（删除/批量删除本来就按格子找敌人）
  view.setEnemyPickable?.(false);
  // 单机没有卫戍协议那套「倒地等再部署」，人倒了就直接从画面消失，不留躺倒姿势
  view.setKnockDownShown?.(false);
  source = {
    get units() { return session.allUnits(); },
    get allyUnits() { return session.allies(); },
    get time() { return session.time(); },
    enemiesInKeys: (keys, by, profile) => session.enemiesInKeys(keys, by, profile),
  };
  view.setBoardArea([{ r0: 0, r1: ROWS - 1, c0: 0, c1: COLS - 1 }]);
  await view.setBoardMode('3d');
  if (seq !== generation) return false;
  view.setStage(stage);
  const meta = session.fieldMeta();
  const reserves = session.allies().filter(u => !u.deployed && u.kind === 'op').map(unitInfo);
  view.enterBattle({ ...meta, preloadFx: reserves });
  // 单位初始 spawn 可能发生在声音解锁之前，音频仍需要完整的登记表。
  audio.setFieldUnits(meta.units, reserves);
  const first = new Map();
  for (const s of spawns) {
    const key = s.enemyKey || s.enemy;
    if (key) first.set(key, Math.min(first.get(key) ?? Infinity, s.time ?? s.at ?? 0));
  }
  incoming = Array.from(first, ([key, time]) => ({ key, time })).sort((a, b) => b.time - a.time);
  prepareWave(session.time());
  // 取景按「地图实际占用 ∪ 部署区」并且强制 fit：自制关卡的地图尺寸不固定，用官方那套半场机位
  // 会把红门/蓝门切在画面外。默认沙盒地图的包围盒与部署区本来就重合，观感不变。
  cameraRect = stageBounds(stage, session.rect());
  view.setCamera('normal', { rect: cameraRect, fit: true, tilt: 30, zoom: BATTLE_ZOOM, instant: true });
  feedback = createBattleFeedback({ view, canvas, level });
  view.setLocalFeed({ on: true, speed: 1 });
  view.debug.interp.update = () => view.debug.interp.snapToNewest();
  view.on('tileClick', onTileClick);
  view.on('pieceClick', onPieceClick);
  syncSkillProjection();
  await withTimeout(next.preloadBattleEffects(), 1500);
  return seq === generation;
}

/**
 * 将真实技能、范围、人格、庇护、记录与封印范围单向投影给专属视效。
 * 伤害与治疗仍由 kit 决定，渲染层不添加状态或推断额外命中。
 */
function syncSkillProjection() {
  if (!view || !source) return;
  const views = view.debug?.views;
  if (!views) return;
  const vina = { actors: [], guards: [] };
  const makoto = { actors: [], records: [], seals: [], protected: [], paralysis: [] };
  const wang = { actors: [], time: source.time };
  const sealed = new Set();
  for (const u of source.units) {
    const v = views.get(u.id);
    if (!v || v.destroyed) continue;
    if (!u.alive || !u.deployed || !(u.hp > 0)) continue;
    if (u.side === 'enemy') {
      if (u.findBuff('makoto:paralysis')) makoto.paralysis.push(v);
      continue;
    }
    const on = !!(u.skill && u.skill.active);
    if (v.skillOn !== on) v.skillOn = on;
    // rangeKeys 只在技能期间有意义；平时置空，避免外沿常亮。
    const keys = on && Array.isArray(u.rangeKeys) ? u.rangeKeys : null;
    if (v.rangeKeys !== keys) v.rangeKeys = keys;
    if (u.mem.wang) {
      const nodes = u.mem.wang.followers.map((n) => ({ ...n }));
      for (const stone of source.allyUnits) {
        if (stone.ownerUnit !== u || !stone.alive || !stone.deployed || !stone.mem.wangNode) continue;
        nodes.push({ ...stone.mem.wangNode, stone: undefined, r: stone.tileR, c: stone.tileC, follower: false });
      }
      wang.actors.push({ view: v, nodes, range: on && u.skill.id === 'skchr_wang_3' ? keys : null });
    }
    if (u.def.charId === 'char_9901_vina') vina.actors.push({ view: v,
      active: on && u.def.skill.id === 'skchr_vina_2', aura: u.def.skill.id === 'skchr_vina_2', glory: !!u.findBuff('vina:glory') });
    if (u.findBuff('protect')?.source?.def?.charId === 'char_9901_vina') vina.guards.push(v);
    if ((u.mem.makotoSafeUntil || 0) > source.time) makoto.protected.push(v);
    const persona = u.mem.customMakoto;
    if (!persona) continue;
    // Persona banks change at runtime; static spawn info still names the starting bank.
    v.setSkillSlot?.(persona.index);
    v.info.skillIndex = persona.index;
    const voice = audio.units.get(u.id);
    if (voice) voice.skillIndex = persona.index;
    makoto.actors.push({ view: v, persona: persona.index, active: on, range: u.rangeKeys || [] });
    if (persona.record) for (const [enemy, amount] of persona.record) {
      const target = views.get(enemy.id);
      if (target && enemy.alive && enemy.deployed) makoto.records.push({ view: target, amount });
    }
    if (persona.index === 2 && on) for (const enemy of source.enemiesInKeys(u.rangeKeys, u, { canHitFly: true })) {
      const target = views.get(enemy.id);
      if (target && !sealed.has(enemy.id)) { sealed.add(enemy.id); makoto.seals.push(target); }
    }
  }
  view.debug.fx.setVinaScene(vina);
  view.debug.fx.setMakotoScene(makoto);
  view.debug.fx.setWangScene(wang);
}

export function warmBattleUnitAssets(info, urgent = true) {
  if (!info?.spine) return Promise.resolve();
  return Promise.all([view?.preloadBattleEffects([info], urgent), audio?.warmBattleSounds([info], urgent)]);
}

export function prepareDeploymentAssets(info) {
  return withTimeout(warmBattleUnitAssets(info), 650);
}

export function presentFrame(snap, ev, pausedEdit = false) {
  prepareWave(snap.t);
  feedback?.ingest(ev);
  if (session.backend() !== 'aue') windUpAttacks();
  syncSkillProjection();
  const visualEvents = pausedEdit ? ev.map(e => e[0] === 'deploy' ? ['deploy', e[1], { quiet: true }] : e) : ev;
  view.pushEvents({ t: 'b.ev', fieldId: snap.fieldId, gt: snap.t, ev: visualEvents });
  view.pushSnapshot({ ...snap, t: 'b.snap', gt: snap.t });
  try { audio.handleBattleEvents(ev); } catch { /* optional audio */ }
}
