import { ammoView, wolfView, negView, coinView, mysticView, chargeView } from '/sim/snapshot.js';
import { COLS } from '/sim/constants.js';
import { ELEMENT } from '/vendor/aue-trial/b25523619c981cb1380928ffe96b0fcd67263e74/packages/content/src/compat/mods.js';

const SNOW_EFFECTS = ['sbell2_ground_01', 'sbell2_ground_02', 'sbell2_ground_03'];

function appendFieldEffects(snap, units) {
  const snow = new Map();
  const effects = [];
  for (const u of units) {
    if (u.def?.charId === 'char_1046_sbell2' && u.alive && u.deployed) {
      for (const [tile, layers] of u.mem.snow || []) {
        if (layers > (snow.get(tile) || 0)) snow.set(tile, layers);
      }
    }
    if (u.defId === 'token_10058_sbell2_icetgt' && u.alive && u.deployed) {
      effects.push([`ice:${u.id}`, 'sbell2_tile_frozen', u.tileC, u.tileR]);
    }
    if (u.def?.charId === 'char_1039_thorn2') {
      if (u.alive && u.deployed && u.b.alliesInGrid(u).some((ally) => ally !== u && ally.kind === 'op')) {
        effects.push([`mind:${u.id}`, 'thorn2_weapon_buff_05', u.x, u.y, null, u.id]);
      }
      for (const zone of u.mem.zones || []) {
        if (!zone.type && zone.t < zone.dur) {
          effects.push([zone.key, 'thorn2_skill_02_token', zone.x, zone.y, 'thorn2_token_start']);
        }
      }
    }
  }
  for (const [tile, layers] of snow) {
    effects.push([`snow:${tile}`, SNOW_EFFECTS[Math.min(layers, SNOW_EFFECTS.length) - 1], tile % COLS, Math.floor(tile / COLS)]);
  }
  if (effects.length) snap.fieldEffects = effects;
}

/** Restore the optional renderer readouts without advancing battle state. */
export function appendReadouts(snap, units, allies = units) {
  const views={ammo:ammoView,wolves:wolfView,neg:negView,coins:coinView,energy:mysticView,charges:chargeView};
  const put=(key,u,value)=>{if(value!=null)(snap[key] ||= []).push([u.id,...(Array.isArray(value)?value:[value])]);};
  for(const u of units){
    if(!u.alive || !u.deployed || u.hidden)continue;
    for(const [key,view] of Object.entries(views))put(key,u,view(u));
    const layers=u.u.buffs.reduce((sum,b)=>sum+Math.max(0,b.shieldHits || 0),0);
    if(layers>=1)put('layers',u,Math.min(999,Math.floor(layers)));
    const burst=u.u.buffs.find(b=>b.key.startsWith('burst:'));
    if(burst){
      const name=Object.keys(ELEMENT).find(name=>ELEMENT[name]===burst.key.slice(6));
      if(name)put('elem',u,[name,1,snap.t+Math.max(0,burst.left)/30,Math.max(0,burst.value)/30]);
    }else{
      let name=null,damage=0;
      for(const [key,value] of Object.entries(u.elem || {}))if(value>damage){name=key;damage=value;}
      if(name)put('elem',u,[name,Math.max(.01,Math.min(.99,Math.floor(damage/(u.s.maxEp || 1000)*100+1e-9)/100)),0,0]);
    }
  }
  appendFieldEffects(snap, allies);
  return snap;
}
