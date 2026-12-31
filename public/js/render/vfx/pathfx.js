import { mountPoint } from './mounts.js';
import { resolveSkill } from './skills.js';

const CLASS = 'AphrisEffectEmitter';
const FIELDS = ['lineEffectKey', 'startPointEffectKey', 'waypointEffectKey', 'endPointEffectKey'];
const ATTACK_HOLD = 0.65;

export const pathEmitter = attack => attack?.emitters?.find(e => e.class === CLASS);
export const pathKeys = emitter => FIELDS.map(key => emitter?.[key]).filter(Boolean);

function channelEmitter(skill) {
  const emitter = {};
  for (const use of skill?.uses || []) {
    for (const field of FIELDS) {
      if (use.from === `${CLASS}._${field}`) emitter[field] = use.keys?.[0];
    }
  }
  return emitter.lineEffectKey ? emitter : null;
}

function corners({ tiles, relays }) {
  const relay = new Set(relays);
  return tiles.filter(([r, c], i) => {
    const prev = tiles[i - 1], next = tiles[i + 1];
    return i > 0 && (!next || relay.has(i) || r - prev[0] !== next[0] - r || c - prev[1] !== next[1] - c);
  });
}

/** Draw the existing prefab's world-space lines along the battle's routed attack. */
export class PathFx {
  constructor(wiring) {
    this.w = wiring;
    this.channels = new Map();
  }

  skillKeys(v, unit) {
    const info = v.info;
    const skillId = resolveSkill(this.w.idx, { info, rec: this.w.opts.record?.(info) }).skillId;
    return pathKeys(channelEmitter(unit.skills?.[skillId] || this.w.idx.skills?.[skillId]));
  }

  attack(v, emitter) {
    const path = this.w.opts.path?.(v.id);
    if (!path || !this.w.ofx.lib.has(emitter.lineEffectKey)) return false;
    return this.play(v, path, emitter, false).length > 0;
  }

  channel(v) {
    if (!v || !this.w.ofx.active) return false;
    const path = this.w.opts.path?.(v.id);
    if (!path?.tiles[1]) return false;
    const { U, on } = this.w.skills.state(v);
    if (!on || !U?.skillId) return false;
    const skill = this.w.unitOf(v)?.skills?.[U.skillId] || this.w.idx.skills?.[U.skillId];
    const old = this.channels.get(v.id);
    const emitter = old?.skill === skill ? old.emitter : channelEmitter(skill);
    if (!emitter || !this.w.ofx.lib.has(emitter.lineEffectKey)) return false;
    const signature = path.tiles.map(p => p.join(',')).join(';') + '|' + path.relays.join(',');
    if (old?.signature === signature && old.handles.some(h => h.alive)) return true;
    this.release(v);
    const handles = this.play(v, path, emitter, true);
    if (!handles.length) return false;
    this.channels.set(v.id, { v, skill, emitter, signature, handles });
    return true;
  }

  hit(v, target) {
    if (!v || !target || !this.channel(v)) return false;
    const skill = this.channels.get(v.id).skill;
    let drew = false;
    for (const use of skill.uses || []) {
      if (use.role !== 'hit') continue;
      for (const key of use.keys || []) {
        if (this.w.playOn(key, target, { flipFrom: v })) drew = true;
      }
    }
    return drew;
  }

  play(v, path, emitter, loop) {
    const ofx = this.w.ofx;
    const tiles = corners(path);
    if (!tiles.length) return [];
    const skin = this.w.skinOf(this.w.unitOf(v));
    const origin = () => mountPoint(skin, emitter.startMountType ?? 2, { ...this.w.pose(v), strike: !loop });
    const zAt = (r, c) => ofx.ctx.heightAt?.(c, r) || 0;
    const points = tiles.map(([r, c]) => [c - 10, r - 9, -zAt(r, c) - (emitter.waypointFixedHeight ?? 0.65)]);
    const handles = [];
    const add = (key, pos, groundZ, track) => {
      if (!key) return;
      const h = ofx.spawn(key, { pos, groundZ }, { owner: v, loop, important: loop, track });
      if (!h) return;
      handles.push(h);
      if (!loop) (ofx.timers ||= []).push({ at: ofx.time + ATTACK_HOLD, fn: () => h.stop() });
    };
    const start = origin();
    const startZ = -(v.z || 0);
    add(emitter.startPointEffectKey, start.slice(), startZ, loop ? fx => fx.place({ pos: origin() }) : null);
    let covered = 0;
    for (const [i, end] of points.entries()) {
      const from = i ? points[i - 1] : start;
      const [r, c] = tiles[i], span = Math.hypot(end[0] - from[0], end[1] - from[1]);
      const lead = covered;
      covered += span;
      const groundZ = -zAt(r, c);
      add(emitter.lineEffectKey, from.slice(), groundZ, fx => {
        const a = loop && i === 0 ? origin() : from;
        const t = !loop && emitter.progressiveDraw ? Math.max(0, Math.min(1, (fx.ctime * 20 - lead) / Math.max(0.01, span))) : 1;
        const b = t === 1 ? end : a.map((x, j) => x + (end[j] - x) * t);
        fx.linkLines(a, b);
      });
      add(i === points.length - 1 ? emitter.endPointEffectKey : emitter.waypointEffectKey, end.slice(), groundZ);
    }
    return handles;
  }

  sync() {
    for (const { v } of this.channels.values()) {
      if (v.destroyed || v.alive === false || !this.w.ofx.active || !this.w.skills.state(v).on) this.release(v);
      else this.channel(v);
    }
  }

  release(v) {
    const old = this.channels.get(v.id);
    if (!old) return;
    for (const h of old.handles) h.stop();
    this.channels.delete(v.id);
  }

  clear() {
    for (const { v } of this.channels.values()) this.release(v);
  }
}
