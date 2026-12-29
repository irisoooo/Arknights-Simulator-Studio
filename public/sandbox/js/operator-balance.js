import { composeTalents } from '../../../shared/loadoutRecord.js';
const TALENT_ONLY = new Set(['spRecovery', 'hpRecoveryPerSec', 'moveSpeed', 'tauntLevel', 'massLevel']);

const num = (label, min = -1e6, max = 1e6, step = 'any') => ({ label, type: 'number', min, max, step });
const text = (label, type = 'text') => ({ label, type });
const pick = (label, options) => ({ label, type: 'select', options });
const check = label => ({ label, type: 'checkbox' });
const range = (label, nullable = true) => ({ label, type: 'range', nullable });
const STATS = {
  maxHp: num('生命上限', 1), atk: num('攻击力', 0), def: num('防御力', 0), res: num('法术抗性', 0, 100),
  cost: num('部署费用', 0, 99, 1), blockCnt: num('阻挡数', 0, 99, 1), bat: num('攻击间隔（秒）', .05, 60),
  aspd: num('攻击速度', 20, 2000), respawnTime: num('再部署时间（秒）', 0, 600),
  spRecovery: num('每秒技力回复', 0, 200), hpRecoveryPerSec: num('每秒生命回复', 0),
  moveSpeed: num('移动速度', .1, 100), tauntLevel: num('嘲讽等级', -2, 2, 1), massLevel: num('重量等级', -100, 100, 1),
};
const POSITION = { MELEE: '近战位', RANGED: '远程位', ALL: '近战与远程位' };
const DAMAGE = { phys: '物理', arts: '法术', true: '真实', heal: '治疗', none: '无伤害' };
const SKILL_TYPES = { AUTO: '自动触发', MANUAL: '手动触发', PASSIVE: '被动' };
const SP = { INCREASE_WITH_TIME: '自动回复', INCREASE_WHEN_ATTACK: '攻击回复',
  INCREASE_WHEN_TAKEN_DAMAGE: '受击回复', ON_DEPLOY: '部署触发', NONE: '无回复' };
const asDamage = value => ({ PHYSICAL: 'phys', MAGICAL: 'arts', ARTS: 'arts', TRUE: 'true', HEAL: 'heal', NONE: 'none' })[value]
  ?? (Object.hasOwn(DAMAGE, value) ? value : 'phys');
const KEY = 'arksim-operator-balance-v1';
const BB_LABELS = { atk:'攻击力修正', atk_scale:'攻击倍率', attack_speed:'攻击速度修正',
  def:'防御力修正', def_scale:'防御倍率', max_hp:'生命上限修正', cost:'费用', stun:'晕眩时间（秒）',
  duration:'效果时间（秒）', duration_override:'效果时间（秒）', times:'触发次数', max_target:'目标上限',
  range_extend:'范围延伸', interval:'间隔（秒）', sp:'技力值', damage_scale:'伤害倍率',
};

export function readBalance() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
const field = (path, spec, value) => ({ ...spec, path, value, key: JSON.stringify(path) });
const fields = (path, record, specs) => Object.entries(specs).filter(([key]) => record?.[key] != null)
  .map(([key, spec]) => field([...path, key], spec, record[key]));
const safeKey = key => !['__proto__', 'constructor', 'prototype'].includes(key);

function parameters(path, source, prefix = '', nested = false) {
  return Object.entries(source || {}).filter(([key]) => safeKey(key)).flatMap(([key, value]) => {
    const next = [...path, key], label = prefix ? prefix + ' / ' + key : key;
    if (nested && value && typeof value === 'object') return parameters(next, value, label, true);
    if (Number.isFinite(value)) return [field(next, num(label), value)];
    if (typeof value === 'boolean') return [field(next, check(label), value)];
    if (typeof value === 'string') return [field(next, text(label), value)];
    return [];
  });
}

function ability(path, record, mechanics, named = true) {
  return [
    ...(named ? [field([...path, 'name'], text('名称'), record.name || '')] : []),
    field([...path, 'desc'], text('说明', 'textarea'), record.desc || ''),
    ...(mechanics ? [field([...path, 'rangeGrid'], range('作用范围'), record.rangeGrid ?? null),
      ...parameters([...path, 'bb'], record.bb).map(f=>({...f,label:BB_LABELS[f.label]||f.label,code:f.label})), ...parameters([...path, 'bbStr'], record.bbStr)] : []),
  ];
}

function skillFields(path, record, native) {
  return [
    ...fields(path, record, {
      skillType: pick('触发方式', SKILL_TYPES), spType: pick('技力回复', SP),
      spCost: num('所需技力', 0, 1000), initSp: num('初始技力', 0, 1000), maxChargeTime: num('最大充能次数', 1, 99, 1),
      duration: num('持续时间（秒，-1 为持续生效）', -1, 3600), durationType: pick('持续方式', { NONE: '常规', AMMO: '弹药' }),
      ...(!native ? { increment: num('单次技力回复量', 0, 1000) } : {}),
    }),
    ...ability(path, record, true),
    ...(!native && record.trigger ? [
      field([...path, 'trigger', 'rule'], text('自动触发条件代码'), record.trigger.rule ?? 'DEFAULT'),
      field([...path, 'trigger', 'customRangeGrid'], range('自动触发判定范围'), record.trigger.customRangeGrid ?? null),
    ] : []),
  ];
}

function tokenFor(tokens, id, owner) {
  const token = tokens[id];
  return token && { ...token, ...token.variants?.[owner] };
}

const cohort = op => Object.fromEntries(Object.entries(op || {})
  .filter(([k])=>k==='trait' || k.startsWith('talent') || k.endsWith('Talents')));
function moduleEffects(record,moduleId) {
  const builds=Object.entries(record.aueDefinitions||{});
  const slot=record.skill?.index??-1;
  const current=builds.find(([key])=>key===moduleId+':'+slot)?.[1];
  const none=builds.find(([key])=>key==='none:'+slot)?.[1];
  if(!current||!none)return [];
  const baseline=new Map(parameters([],cohort(none.operator),'',true).map(f=>[f.key,f.value]));
  return parameters([],cohort(current.operator),'',true).filter(f=>f.type!=='text' && baseline.get(f.key)!==f.value)
    .map(f=>field(['moduleEffects',moduleId,...f.path],f,f.value));
}

export function describeOperator(record, tokens = {}, loadout = null, storedFields = false) {
  const native = !!record.aueNative, baseKey = record.statsBase ? 'statsBase' : 'stats';
  const groups = [{ title: '基础属性与部署', tab: 'basic', fields: [
    ...fields([], record, { name: text('干员名称'), position: pick('部署位置', POSITION) }),
    ...(storedFields ? [field(['dmgType'], pick('普攻伤害类型', DAMAGE), asDamage(record.dmgType))] : []),
    ...fields([baseKey], record[baseKey], Object.fromEntries(Object.entries(STATS).filter(([key])=>!TALENT_ONLY.has(key)))),
    field(['rangeGrid'], range('普攻范围',false), record.rangeGrid ?? []),
    ...(storedFields && !native ? [
      field(['canHitFly'], check('可攻击空中目标'), record.canHitFly ?? record.position === 'RANGED'),
      ...fields([], record, { attackKind: pick('普攻方式', { melee:'近战', ranged:'远程', heal:'治疗' }),
        projectile: pick('弹道', Object.fromEntries(['none','beam','arrow','bolt','bomb','lob','orb','drone','boomerang'].map(id=>[id,id]))),
        splashRadius: num('溅射半径', 0, 20),
      }),
    ] : []),
  ] }];
  if(record.skills?.length)groups.push({title:'默认配装',tab:'skills',fields:[
    field(['defaults','skill'],pick('默认技能',Object.fromEntries(record.skills.map(s=>[s.index,'S'+(s.index+1)+' · '+s.name]))),String(record.skill?.index??0)),
  ]});
  (record.skills || []).forEach((s,i)=>groups.push({ title: 'S' + (s.index+1) + ' · ' + s.name, tab:'skills', fields:skillFields(['skills',i],s,native) }));
  const trait = record.traitBase || record.trait;
  const traitText=trait?.desc || '普攻伤害 · '+DAMAGE[asDamage(record.dmgType)];
  groups.push({ title: record.subProfessionName || '分支模板', tab:'trait', note:traitText,
    fields:storedFields && trait ? ability(['traitBase'],trait,!native,false) : [] });
  (record.talentsBase || record.talents || []).forEach((t,i)=>{
    if(!t.hidden || storedFields)groups.push({
      title:t.name || '天赋 '+(i+1),tab:'talents',note:t.desc,fields:storedFields?ability(['talentsBase',i],t,!native):[],
    });
  });
  if(record.modules?.length)groups.push({title:'默认配装',tab:'modules',fields:[
    field(['defaults','module'],pick('默认模组',{none:'不装备',...Object.fromEntries(record.modules.map(m=>[m.uniEquipId,m.name]))}),record.module?.id||'none'),
  ]});
  (record.modules || []).forEach((m,i)=>{
    const path=['modules',i];
    groups.push({ title:m.name,tab:'modules',fields:[
      field([...path,'name'],text('名称'),m.name),
      ...Object.entries(STATS).filter(([stat])=>!TALENT_ONLY.has(stat)||Object.hasOwn(m.attr||{},stat)).map(([stat,spec])=>field([...path,'attr',stat],num(spec.label+'加成'),m.attr?.[stat]??0)),
      ...(m.traitOverride ? ability([...path,'traitOverride'],m.traitOverride,!native,false) : []),
      ...(m.talentChanges || []).flatMap((t,j)=>ability([...path,'talentChanges',j],t,!native)
        .map(f=>({...f,label:'天赋 '+(j+1)+' · '+f.label}))),
      ...moduleEffects(record,m.uniEquipId).map(f=>({...f,label:'额外效果 · '+f.label})),
    ] });
  });
  for (const id of record.tokens || []) {
    const t = tokenFor(tokens,id,record.chessId);
    if (!t) continue;
    const path=['summons',id];
    groups.push({ title:t.name,tab:'summons',fields:[
      field([...path,'name'],text('名称'),t.name),
      field([...path,'description'],text('说明','textarea'),t.description ?? t.desc ?? ''),
      ...fields([...path,'stats'],t.stats,{ ...STATS, deployLimit:num('同时部署上限',1,99,1),deckStack:num('储备上限',0,99,1) }),
      ...fields(path,t,{count:num('初始数量',0,99,1)}),
      field([...path,'rangeGrid'],range('攻击范围',false),t.rangeGrid ?? []),
      ...(t.skill?.skillId && !t.skill.skillId.startsWith('skcom_withdraw') ? skillFields([...path,'skill'],t.skill,native) : []),
    ] });
  }
  for (const [key, build] of Object.entries(record.aueDefinitions || {})) {
    if (loadout !== null && loadout !== key) continue;
    const path=['aueDefinitions',key], op=build.operator;
    const talents=Object.fromEntries(Object.entries(op).filter(([k])=>k.startsWith('talent') || k.endsWith('Talents')));
    const group = (title, target, source, tab='engine') => groups.push({ title, tab, loadout:key, fields:parameters(target,source,'',true) });
    if(storedFields){
      group('分支模板参数', [...path,'operator','trait'], op.trait, 'trait');
      group('专属天赋参数', [...path,'operator'], talents, 'talents');
    }
    group('普攻时序', [...path,'operator','attack'], op.attack);
    const { id, type, sp, cost, init, charges, duration, ammo, bb, range: _range, ...extra } = op.skill || {};
    group('技能特殊参数', [...path,'operator','skill'], extra);
    for (const [id,t] of Object.entries(build.tokens || {})) {
      const { name, char, profession, branch, range: _range, ...params } = t;
      group('召唤物 · '+name,[...path,'tokens',id],params);
    }
  }
  return groups.filter(g=>g.fields.length || g.note);
}

export function validField(f, value) {
  if (f.type==='number') return Number.isFinite(value) && value>=f.min && value<=f.max && (f.step!==1 || Number.isInteger(value));
  if (f.type==='select') return typeof value==='string' && Object.hasOwn(f.options,value);
  if (f.type==='checkbox') return typeof value==='boolean';
  if (f.type==='range') return (value===null && f.nullable) || (Array.isArray(value) && value.length<=441
    && value.every(pair=>Array.isArray(pair) && pair.length===2 && pair.every(n=>Number.isInteger(n) && Math.abs(n)<=20)));
  if(f.path.length===1 && f.path[0]==='name' && !String(value??'').trim())return false;
  return typeof value==='string' && value.length<=(f.type==='textarea'?4000:160);
}

export function balanceEdits(record, tokens, saved) {
  if (!saved || typeof saved!=='object') return [];
  const baseKey=record.statsBase?'statsBase':'stats';
  const changes=saved.changes || Object.fromEntries(Object.entries(saved).map(([key,value])=>[
    JSON.stringify([baseKey,key]),value,
  ]));
  return describeOperator(record,tokens,null,true).flatMap(g=>g.fields).flatMap(f=>{
    const value=changes[f.key];
    return validField(f,value) && JSON.stringify(value)!==JSON.stringify(f.value) ? [{...f,edited:value}] : [];
  });
}

function set(record,path,value) {
  let target=record;
  for(const key of path.slice(0,-1)) target=target[key] ??= {};
  target[path.at(-1)]=structuredClone(value);
}

function apply(record, edits, skip=0) {
  for (const {path,edited} of edits) {
    const key=path.slice(skip);
    set(record,key,edited);
    if(key.at(-1)==='desc') set(record,[...key.slice(0,-1),'descRaw'],edited);
  }
}

const rounded=n=>Math.round(n*1e6)/1e6;
const diff=(before,after,k)=>(after?.[k]||0)-(before?.[k]||0);
const coords=grid=>grid?.map(([row,col])=>({row,col}));

function adjusted(source, before, after, oldModule, newModule, native=false) {
  const result={...source};
  for (const [key,spec] of Object.entries(STATS)) {
    const delta=diff(before,after,key)+diff(oldModule,newModule,key);
    if(!delta)continue;
    const dest=native && key==='bat'?'baseAttackTime':key;
    const initial=source[dest]??before?.[key];
    if(Number.isFinite(initial))result[dest]=Math.max(spec.min,rounded(initial+delta));
  }
  return result;
}

function tuneSkill(original,before,after,compileSkill) {
  if (!original || !before || !after || JSON.stringify(before)===JSON.stringify(after)) return original;
  const result={...original};
  const compile=s=>compileSkill?.(s.skillId,{
    skillType:s.skillType,durationType:s.durationType,duration:s.duration,description:before.desc,rangeId:null,spData:s,
    blackboard:Object.entries(s.bb||{}).map(([key,value])=>({key,value})),
  });
  const old=compile(before), next=compile(after);
  if(old&&next)for(const key of new Set([...Object.keys(old),...Object.keys(next)])){
    if(JSON.stringify(old[key])===JSON.stringify(next[key]))continue;
    if(Object.hasOwn(next,key))result[key]=next[key];else delete result[key];
  }
  if(JSON.stringify(before.rangeGrid)!==JSON.stringify(after.rangeGrid)){
    if(after.rangeGrid)result.range=coords(after.rangeGrid);else delete result.range;
  }
  return result;
}

function tuneSummon(current, baseline, edits) {
  const result=structuredClone(current);
  apply(result,edits.filter(e=>e.path[2]!=='skill'||current.skill),2);
  for(const {path,edited} of edits.filter(e=>e.path[2]==='stats')){
    const k=path[3], old=current.stats?.[k], base=baseline.stats?.[k];
    if(Number.isFinite(old)&&Number.isFinite(base))result.stats[k]=Math.max(STATS[k]?.min??0,rounded(old+edited-base));
  }
  return result;
}

export function applyRosterBalance(records,tokens,settings,compileSkill) {
  const operators={...records}, summons={...tokens};
  for(const [id,saved] of Object.entries(settings)){
    if(!Object.hasOwn(records,id))continue;
    const original=records[id], edits=balanceEdits(original,tokens,saved);
    if(!edits.length)continue;
    const next=structuredClone(original), common=edits.filter(e=>!['aueDefinitions','summons','moduleEffects'].includes(e.path[0]));
    apply(next,common);
    if (common.some(e=>e.path[0]==='canHitFly')) next.balanceAir=true;
    const baseBefore=original.statsBase||original.stats, baseAfter=next.statsBase||next.stats;
    const moduleOf=(r,key)=>r.modules?.find(m=>m.uniEquipId===key);
    const defaultId=original.module?.id, newId=next.defaults?.module??defaultId;
    const oldMod=moduleOf(original,defaultId), newMod=moduleOf(next,newId);
    next.stats=adjusted(original.stats,baseBefore,baseAfter,oldMod?.attr,newMod?.attr);
    const skillSlot=next.defaults?.skill==null?original.skill?.index:Number(next.defaults.skill);
    next.skill=next.skills?.find(s=>s.index===skillSlot)??next.skill;
    if(next.defaults?.skill!=null)for(const skill of next.skills)skill.isDefault=skill.index===skillSlot;
    if(next.defaults?.module!=null){
      for(const module of next.modules)module.isDefault=module.uniEquipId===newId;
      next.module=newMod?{id:newId,name:newMod.name,type:newMod.typeName,level:newMod.level,active:true}
        :{id:null,name:null,type:null,level:0,active:false};
    }
    delete next.defaults;
    if(common.some(e=>['traitBase','talentsBase','modules','defaults'].includes(e.path[0]))){
      next.trait=newMod?.traitOverride||next.traitBase||next.trait;
      next.talents=composeTalents(next.talentsBase||original.talents,newMod?.talentChanges);
      if(next.module&&newMod)next.module.name=newMod.name;
    }
    for(const [key,build] of Object.entries(original.aueDefinitions||{})){
      const [moduleId,slot]=key.split(':');
      const op=adjusted(build.operator,baseBefore,baseAfter,moduleOf(original,moduleId)?.attr,moduleOf(next,moduleId)?.attr,true);
      op.name=next.name;
      if(original.position!==next.position)op.position=next.position;
      if(original.dmgType!==next.dmgType)op.dmgType=next.dmgType;
      if(common.some(e=>e.path[0]==='rangeGrid'))op.range=coords(next.rangeGrid)||build.operator.range;
      if(op.skill)op.skill=tuneSkill(op.skill,original.skills.find(s=>s.index===Number(slot)),
        next.skills.find(s=>s.index===Number(slot)),compileSkill);
      const moduleEdits=edits.filter(e=>e.path[0]==='moduleEffects'&&e.path[1]===moduleId);
      for(const e of moduleEdits){
        const path=e.path.slice(2), value=path.reduce((parent,k)=>parent?.[k],op);
        if(typeof value===typeof e.edited)set(op,path,e.edited);
      }
      next.aueDefinitions[key].operator=op;
    }
    for(const tokenId of new Set(edits.filter(e=>e.path[0]==='summons').map(e=>e.path[1]))){
      const patch=edits.filter(e=>e.path[0]==='summons'&&e.path[1]===tokenId);
      const old=tokenFor(summons,tokenId,id), external=summons[tokenId], variant=tuneSummon(old,old,patch);
      for(const dimension of ['bySkill','byModule']){
        if(variant[dimension])for(const [k,t] of Object.entries(variant[dimension])){
          const {bySkill,byModule,...base}=old;
          variant[dimension][k]=tuneSummon({...base,...t},old,patch);
        }
      }
      summons[tokenId]={...external,variants:{...external.variants,[id]:variant}};
      for(const build of Object.values(next.aueDefinitions||{})){
        const t=build.tokens?.[tokenId];
        if(!t)continue;
        const tuned=adjusted(t,old.stats,variant.stats,null,null,true);
        tuned.name=variant.name;
        if(patch.some(e=>e.path[2]==='rangeGrid')&&variant.rangeGrid)tuned.range=coords(variant.rangeGrid);
        if(t.summon&&patch.some(e=>e.path[2]==='count'||e.path[3]==='deployLimit')){
          const count=variant.count??t.summon.cap;
          tuned.summon={...t.summon,cap:Math.max(count,variant.stats?.deployLimit??1)};
        }
        if(t.skill)tuned.skill=tuneSkill(t.skill,old.skill,variant.skill,compileSkill);
        build.tokens[tokenId]=tuned;
      }
    }
    apply(next,edits.filter(e=>e.path[0]==='aueDefinitions'));
    operators[id]=next;
  }
  return {operators,tokens:summons};
}
