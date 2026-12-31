#!/usr/bin/env node
// Audit installed battle assets and optionally register locally available sound banks.
import fs from 'node:fs';
import path from 'node:path';
import { assignSkillModeSfx, indexAudio, skillSoundBank } from './assets/audio.mjs';
import { charModesFromIndex } from './assets/plan.mjs';
import { contentHash } from './assets/manifest.mjs';
import { planFor, planKeys, unitKeyOf, bindingKeys } from '../public/js/render/vfx/skills.js';
import { compileEffect } from '../public/js/render/vfx/effect.js';
import { auditFxCoverage } from './assets/fx-coverage.mjs';
import { readFxPackage } from './assets/fx-package.mjs';
import { fxCatalogReport } from './setup.mjs';

const root = path.resolve(import.meta.dirname, '..');
const publicDir = path.join(root, 'public');
const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
function diskPath(url) {
  const local = decodeURIComponent(url.split(/[?#]/, 1)[0]).replace(/^\/(assets|fonts)\/~[0-9a-f]{8,64}\//, '/$1/');
  return path.join(local.startsWith('/data/') ? root : local.startsWith('/music/') ? path.join(root, 'content') : publicDir, local);
}
function isFile(url) {
  if (typeof url !== 'string') return false;
  const info = fs.statSync(diskPath(url), { throwIfNoEntry: false });
  return info?.isFile() && info.size > 0;
}
function collectUrls(value, urls = new Set()) {
  if (typeof value === 'string' && /^\/(assets|fonts|music|data)\//.test(value)) urls.add(value);
  else if (value && typeof value === 'object') for (const child of Object.values(value)) collectUrls(child, urls);
  return urls;
}
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const strict = args.includes('--strict');
const reportPath = args.find(arg => arg.startsWith('--json='))?.slice(7);
const listPath = 'data/local-fx.json';
if (!fs.existsSync(path.join(root, listPath))) {
  const result = { state: 'missing', detail: '未找到本机特效清单。安装方式见 README 的本机素材章节。' };
  if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n');
  console.log(result.detail);
  process.exit(strict || apply ? 1 : 0);
}
const list = read(listPath);
const packageReport = fxCatalogReport(list);
const { index, problems } = readFxPackage(root, list);
if (packageReport.state !== 'ok' || problems.length) {
  const result = { state: 'incompatible', problems: [...(packageReport.state !== 'ok' ? [packageReport.detail] : []), ...problems] };
  if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n');
  console.error(result.problems.join('\n'));
  process.exit(1);
}
const manifest = read('data/assets.json');
const roster = { ...read('data/operator-library.json').operators, ...read('data/aue-operators.json').operators };
const groups = list.groups;
const soundSource = '.cache/gamedata/excel/audio_data.json';
const audio = fs.existsSync(path.join(root, soundSource)) ? indexAudio(read(soundSource)) : null;
if (apply && !audio) throw new Error('缺少本机音效银行数据 ' + soundSource);

const rosterRows = Object.values(roster);
const chars = new Map(rosterRows.map(record => [record.charId, record]));
const units = manifest.audio.sfx.units;
const pools = manifest.audio.sfx.pools ??= {};
const audioMissingFiles = new Set();
const missingFileRows = [];
const fxLinks = [];
const unmapped = [];
const soundRows = [];
const added = [];
const modeData = charModesFromIndex(index);
const indexes = ['attack', 'hit', 'born', 'die', 'skill'];
const indexed = ['skills', 'attacks', 'hits', 'skillLoops', 'skillEnds'];
const soundUrls = bank => [
  ...indexes.map(key => bank?.[key]),
  ...indexed.flatMap(key => Object.values(bank?.[key] || {})),
].filter(url => typeof url === 'string');
const pathsBefore = collectUrls(manifest);
let linkedSlots = 0;
let prefabCount = 0;

for (const [group, entries] of Object.entries(groups)) {
  for (const [key, value] of Object.entries(entries)) {
    for (const field of ['path', 'half']) if (value[field] && !isFile(value[field])) {
      missingFileRows.push({ group, key, field, url: value[field] });
    }
  }
}
const badPrefabs = [];
const prefabRefs = new Map();
for (const [key, value] of Object.entries(groups['fx/prefabs'])) {
  if (!isFile(value.path)) continue;
  try {
    const prefab = JSON.parse(fs.readFileSync(diskPath(value.path), 'utf8'));
    const def = compileEffect(prefab, {});
    if (!def) throw Error('空预制体');
    prefabCount++;
    prefabRefs.set(key, { textures: def.textures, meshes: prefab.meshes || [], effects: def.refs });
    for (const [kind, keys] of [['fx/tex', def.textures], ['fx/mesh', prefab.meshes || []], ['fx/prefabs', def.refs]]) {
      for (const ref of keys) if (!ref.startsWith('builtin:') && !groups[kind]?.[ref]) badPrefabs.push({ key, group: kind, ref });
    }
  } catch (error) { badPrefabs.push({ key, error: error.message }); }
}

for (const record of rosterRows) {
  const unitKey = unitKeyOf(index, [record.spine, record.charId, record.chessId]);
  for (const [slot, skill] of (record.skills || []).entries()) {
    const result = planFor(index, { info: { side: 'ally', skillIndex: skill.index ?? slot }, rec: record, unitKey });
    const { plan, skillId } = result;
    if (!plan) { fxLinks.push({ name: record.name, skill: skill.skillId, reason: result.reason }); continue; }
    const keys = new Set([...planKeys(plan), ...bindingKeys(index, skillId)]);
    const entry = index.units[unitKey]?.skills?.[skillId] || index.skills[skillId];
    for (const key of entry?.projectiles || []) for (const name of index.projectiles[key]?.effects || []) keys.add(name);
    for (const effect of keys) if (!groups['fx/prefabs'][effect]) fxLinks.push({ name: record.name, skill: skillId, effect });
    for (const detail of plan.unmapped) if (detail.reason !== 'bound') unmapped.push({ name: record.name, skill: skillId, ...detail });
    linkedSlots++;
  }
}

function addCue(record, bank, table, slot, paths) {
  if (!paths?.length || bank[table]?.[slot]) return;
  const urls = paths.map(file => '/assets/audio/sfx/' + file);
  const url = urls.find(isFile);
  const row = { name: record.name, char: record.charId, slot, role: table, url: url ?? urls[0] };
  if (!url) { soundRows.push({ ...row, status: '缺文件' }); return; }
  if (!apply) { soundRows.push({ ...row, status: '可补登记' }); return; }
  (bank[table] ??= {})[slot] = url;
  if (table === 'attacks' || table === 'hits') {
    const role = table === 'attacks' ? 'attack' : 'hit';
    const pool = audio.poolOf(paths);
    const mix = audio.mixOf(paths);
    if (mix) (bank[role + 'Mix'] ??= {})[slot] ??= mix;
    if (pool) {
      const { id, ...params } = pool;
      pools[id] ??= params;
      (bank[role + 'Pools'] ??= {})[slot] ??= id;
    }
  }
  added.push(row);
}

if (audio) for (const record of chars.values()) {
  const id = record.charId;
  const bank = units[id] ?? {};
  const cm = modeData.get(id);
  const skills = (record.skills || []).map((skill, slot) => {
    const start = skillSoundBank(audio, skill, 'ON_SKILL_START');
    const end = skillSoundBank(audio, skill, 'ON_SKILL_FINISH');
    const i = skill.index ?? slot;
    const mode = cm?.skillMode.get(skill.skillId);
    // Old manifests kept just the default slot when it had the only start cue.
    const registered = !bank.skills && start?.some(file => bank.skill === '/assets/audio/sfx/' + file);
    if (registered && apply) (bank.skills ??= {})[i] = bank.skill;
    if (!registered) addCue(record, bank, 'skills', i, start);
    addCue(record, bank, 'skillEnds', i, end);
    return { index: i, skillId: skill.skillId, mode: Number.isInteger(mode) ? mode : null, start: start?.[0] ?? null };
  });
  const assigned = assignSkillModeSfx(audio.unitBanks.get(id), skills, cm?.modes, cm?.skillMode);
  for (const table of ['attacks', 'hits']) for (const [slot, sounds] of Object.entries(assigned[table])) {
    addCue(record, bank, table, slot, sounds);
  }
  for (const [slot, skill] of (record.skills || []).entries()) {
    const cue = skillSoundBank(audio, skill, 'ON_SKILL_SPECIAL_POINT');
    if (cue) soundRows.push({ name: record.name, char: id, slot: skill.index ?? slot, role: 'special',
      status: cue.some(file => isFile('/assets/audio/sfx/' + file)) ? '缺触发事件' : '缺文件及触发事件' });
  }
  if (apply && Object.keys(bank).length) units[id] = bank;
}
for (const bank of Object.values(units)) for (const url of soundUrls(bank)) if (!isFile(url)) audioMissingFiles.add(url);

if (apply) {
  const newFiles = [...new Set(Object.values(units).flatMap(soundUrls))].filter(url => !pathsBefore.has(url));
  manifest.stats.files += newFiles.length;
  manifest.stats.bytes += newFiles.reduce((n, url) => n + fs.statSync(diskPath(url)).size, 0);
  manifest.stats.sfxUnits = Object.keys(units).length;
  const { version, generator, hash, stats, ...assets } = manifest;
  manifest.hash = contentHash(assets);
  const destination = path.join(root, 'data/assets.json');
  const temporary = destination + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify(manifest) + '\n');
    fs.renameSync(temporary, destination);
  } finally { fs.rmSync(temporary, { force: true }); }
}
const urls = collectUrls(manifest);
const localAssets = read('data/local-assets.json');
collectUrls(localAssets.groups, urls);
const unfound = [...urls].filter(url => !isFile(url));
const battleSounds = [...collectUrls(manifest.audio.sfx)].filter(url => /^\/assets\/audio\/sfx\//.test(url) && isFile(url));
const summary = {
  localManifestFiles: urls.size, localManifestMissing: unfound.length, battleSoundFiles: battleSounds.length,
  operators: chars.size, mappedFxSkillSlots: linkedSlots, fxPrefabCount: prefabCount, fxMissingFiles: missingFileRows.length,
  fxBadPrefabs: badPrefabs.length, fxMappingGaps: fxLinks.length, fxUnmappedCues: unmapped.length, audioMetadata: !!audio,
  audioMissingRegisteredFiles: audioMissingFiles.size, audioAdded: added.length,
  soundRows: Object.fromEntries(['可补登记', '缺文件', '缺触发事件', '缺文件及触发事件'].map(key => [key, soundRows.filter(row => row.status === key).length])),
};
const coverage = auditFxCoverage(index, rosterRows, new Set(prefabRefs.keys()), prefabRefs);
summary.coverage = coverage.summary;
const result = { summary, coverage, missingManifestFiles: unfound, battleSoundFiles: battleSounds, fxFiles: missingFileRows, badPrefabs, fxLinks, fxUnmappedCues: unmapped, audioAdded: added, soundRows, audioMissingRegisteredFiles: [...audioMissingFiles] };
if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
if (summary.fxMissingFiles || summary.fxBadPrefabs || coverage.summary.indexedRefsWithoutPrefab
  || (strict && (summary.localManifestMissing || summary.audioMissingRegisteredFiles))) process.exitCode = 1;


