import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { EXPECTED_FX } from '../local-extract/expected.mjs';

const sections = [
  { key: 'index', kind: 'fx-index', version: EXPECTED_FX.indexVersion, table: 'prefabs', group: 'fx/prefabs' },
  { key: 'textures', kind: 'fx-textures', version: EXPECTED_FX.formatVersion, table: 'textures', group: 'fx/tex' },
];

/** Confirm that the local catalogue and the two files used by the renderer describe the same extraction. */
export function readFxPackage(root, catalogue) {
  const problems = [], documents = {};
  for (const { key, kind, version, table, group } of sections) {
    const file = key + '.json';
    let bytes, doc;
    try {
      bytes = fs.readFileSync(path.join(root, 'public/assets/local/fx', file));
      doc = JSON.parse(bytes.toString('utf8'));
    } catch {
      problems.push(`${file} 缺失或损坏`);
      continue;
    }
    documents[key] = doc;
    if (doc?.format !== kind || doc.version !== version) {
      problems.push(`${file} 版本不兼容，需版本 ${version}`);
      continue;
    }
    const entry = catalogue?.groups?.fx?.[key];
    if (entry?.sha256 && createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
      problems.push(`${file} 与素材清单的校验值不符`);
    }
    const declared = catalogue?.groups?.[group] || {};
    const actual = Object.keys(doc[table] || {});
    if (!doc[table] || actual.length !== Object.keys(declared).length
      || actual.some(name => !Object.hasOwn(declared, name))) {
      problems.push(`${file} 的${key === 'index' ? '预制体' : '贴图'}与清单不一致`);
    }
  }
  const index = documents.index;
  if (index && catalogue?.client && index.source?.client && catalogue.client !== index.source.client) {
    problems.push('特效索引和素材清单来自不同客户端版本');
  }
  if (index?.set && catalogue?.set && index.set !== catalogue.set) problems.push('特效索引和素材清单的提取范围不同');
  return { index, textures: documents.textures, problems };
}
