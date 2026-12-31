
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseStory } from '../../shared/interlude.js';
import { sendJson } from '../http/common.js';

const ENDPOINT = '/api/interlude-stories';
const ID = /^[a-f0-9-]{36}$/i;
const fail = (req, res, status, error) => sendJson(req, res, status, { error });
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const seriesName = value => typeof value === 'string' ? value.trim() : '';

function readDialogue(value) {
  const book = parseStory(value);
  book.nodes = book.nodes.filter(node => node.type === 'line');
  if (!book.title.trim()) throw Error('请填写篇名');
  if (!book.nodes.length) throw Error('请添加台词');
  return book;
}

export function createStoryApi({ directory, readBody, readLevels }) {
  const file = id => path.join(directory, id + '.json');
  const orderFile = path.join(directory, 'series-order.json');
  const namesFile = path.join(directory, 'series-names.json');
  let pending = Promise.resolve();

  function entryOf(id, stored) {
    const script = stored.book === null ? null : parseStory(stored.book ?? stored);
    const nodes = script?.nodes.filter(node => node.type === 'line') ?? [];
    return {
      id, seriesKey: stored.series || '未归类', addedAt: stored.addedAt || 0, levelId: stored.levelId,
      detached: stored.detached === true,
      battles: stored.battles ?? script?.nodes.filter(node => node.type === 'battle') ?? [],
      book: nodes.length ? { ...script, nodes } : null,
      title: script?.title,
    };
  }

  async function readEntries() {
    const filenames = await fs.readdir(directory).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const ids = filenames.filter(name => name.endsWith('.json') && ID.test(name.slice(0, -5))).map(name => name.slice(0, -5));
    return (await Promise.all(ids.map(async id => {
      try { return entryOf(id, await readJson(file(id))); }
      catch { return null; }
    }))).filter(Boolean);
  }

  async function readMap(destination) {
    try { return new Map(Object.entries(await readJson(destination))); }
    catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
  }

  async function getLevelNames() {
    return new Map((await readLevels()).filter(({ level }) => typeof level?.id === 'string')
      .map(({ file: filename, level }) => [level.id, level.name?.trim() || filename.slice(0, -5)]));
  }

  function describe(entry, names, levelNames) {
    const battles = entry.detached ? [] : entry.battles.map(({ level, name }) => ({
      level, name: levelNames.get(level) ?? name, available: levelNames.has(level),
    }));
    return {
      id: entry.id, seriesKey: entry.seriesKey, series: names.get(entry.seriesKey) || entry.seriesKey,
      title: battles.length === 1 ? battles[0].name : entry.title || entry.book?.title || '未命名关卡',
      storyTitle: entry.book?.title, hasDialogue: !!entry.book, inSeries: !entry.detached, battles,
    };
  }

  async function list() {
    const [entries, names, orders, levelNames] = await Promise.all([
      readEntries(), readMap(namesFile), readMap(orderFile), getLevelNames(),
    ]);
    const groups = new Map();
    entries.sort((a, b) => a.addedAt - b.addedAt || a.id.localeCompare(b.id));
    for (const entry of entries) {
      if (entry.detached && !entry.book) continue;
      if (!groups.has(entry.seriesKey)) groups.set(entry.seriesKey, []);
      groups.get(entry.seriesKey).push(describe(entry, names, levelNames));
    }
    for (const [key, group] of groups) {
      if (!Array.isArray(orders.get(key))) continue;
      const rank = new Map(orders.get(key).map((id, i) => [id, i]));
      group.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size));
    }
    return Array.from(groups.values()).flat();
  }

  async function write(destination, value) {
    await fs.mkdir(directory, { recursive: true });
    const temporary = destination + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temporary, JSON.stringify(value, null, 2), 'utf8');
      await fs.rename(temporary, destination);
    } finally { await fs.rm(temporary, { force: true }); }
  }

  function mutate(work) {
    const result = pending.then(work);
    pending = result.catch(() => {});
    return result;
  }

  return async function handleStory(req, res, pathname) {
    const collection = pathname === ENDPOINT;
    const id = collection ? null : pathname.slice(ENDPOINT.length + 1);
    if (!collection && !ID.test(id)) return fail(req, res, 404, '条目不存在');

    if (['GET', 'HEAD'].includes(req.method)) {
      try {
        if (collection) return sendJson(req, res, 200, { stories: await list() });
        const [stored, names, levels] = await Promise.all([readJson(file(id)), readMap(namesFile), getLevelNames()]);
        const entry = entryOf(id, stored);
        return sendJson(req, res, 200, { ...describe(entry, names, levels), book: entry.book });
      } catch (error) {
        if (error.code === 'ENOENT') return fail(req, res, 404, '条目不存在');
        throw error;
      }
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') return fail(req, res, 403, '请在本机模拟器中操作');

    if (!collection && req.method === 'DELETE') {
      return mutate(async () => {
        try {
          const destination = file(id);
          const stored = await readJson(destination);
          if (!entryOf(id, stored).battles.length) return fail(req, res, 400, '请选择要移出系列的关卡');
          if (!stored.detached) await write(destination, { ...stored, detached: true });
          return sendJson(req, res, 200, { ok: true });
        } catch (error) {
          if (error.code === 'ENOENT') return fail(req, res, 404, '关卡条目不存在');
          throw error;
        }
      });
    }

    if (collection && req.method === 'PATCH') {
      let input;
      try { input = JSON.parse(await readBody(req, 2048)); }
      catch (error) { return fail(req, res, 400, error.message); }
      return mutate(async () => {
        const stories = (await list()).filter(entry => entry.inSeries);
        if (Object.hasOwn(input ?? {}, 'name')) {
          const name = seriesName(input.name);
          const key = input.seriesKey;
          if (!name || name.length > 40) return fail(req, res, 400, '系列名称须为 1–40 字');
          const group = stories.find(entry => entry.seriesKey === key);
          if (!group) return fail(req, res, 404, '系列不存在');
          if (stories.some(entry => entry.seriesKey !== key && entry.series === name)) {
            return fail(req, res, 409, '已有同名系列');
          }
          const names = await readMap(namesFile);
          names.set(key, name);
          await write(namesFile, Object.fromEntries(names));
        } else {
          if (!ID.test(input?.id) || ![-1, 1].includes(input.direction)) return fail(req, res, 400, '排序参数无效');
          const entry = stories.find(entry => entry.id === input.id);
          if (!entry) return fail(req, res, 404, '条目不存在');
          const ids = stories.filter(other => other.seriesKey === entry.seriesKey).map(other => other.id);
          const at = ids.indexOf(entry.id), to = at + input.direction;
          if (to >= 0 && to < ids.length) {
            [ids[at], ids[to]] = [ids[to], ids[at]];
            const orders = await readMap(orderFile);
            orders.set(entry.seriesKey, ids);
            await write(orderFile, Object.fromEntries(orders));
          }
        }
        return sendJson(req, res, 200, { stories: await list() });
      });
    }

    const adding = collection && req.method === 'POST', updating = !collection && req.method === 'PUT';
    if (!adding && !updating) return fail(req, res, 405, '操作不可用');
    let input, book, series;
    try {
      input = JSON.parse(await readBody(req, 8_388_608));
      if (adding) {
        series = seriesName(input.series);
        if (!series || series.length > 40) throw Error('系列名称须为 1–40 字');
      }
      if (updating || !Object.hasOwn(input, 'levelId')) book = readDialogue(input.book);
    } catch (error) { return fail(req, res, 400, error.message); }

    return mutate(async () => {
      if (updating) {
        try {
          const stored = await readJson(file(id));
          const entry = entryOf(id, stored);
          await write(file(id), { ...stored, battles: entry.battles, book });
          return sendJson(req, res, 200, { id });
        } catch (error) {
          if (error.code === 'ENOENT') return fail(req, res, 404, '条目不存在');
          throw error;
        }
      }
      const [entries, names] = await Promise.all([readEntries(), readMap(namesFile)]);
      const matching = entries.find(entry => (names.get(entry.seriesKey) || entry.seriesKey) === series);
      // A renamed series keeps its original key. Reusing its old name starts a different series.
      const seriesKey = matching?.seriesKey ?? (names.has(series) ? randomUUID() : series);
      let levelName;
      if (!book) {
        levelName = (await getLevelNames()).get(input.levelId);
        if (!levelName) return fail(req, res, 400, '请选择本机关卡库中的关卡');
        const existing = entries.find(entry => entry.seriesKey === seriesKey && !entry.detached &&
          entry.battles.some(node => node.level === input.levelId));
        if (existing) return sendJson(req, res, 200, { id: existing.id });
        const detached = entries.find(entry => entry.seriesKey === seriesKey && entry.detached && entry.levelId === input.levelId);
        if (detached) {
          const stored = await readJson(file(detached.id));
          await write(file(detached.id), { ...stored, detached: false });
          return sendJson(req, res, 200, { id: detached.id });
        }
      }
      const added = randomUUID();
      const record = { series: seriesKey, addedAt: Date.now(), book: book ?? null };
      if (!book) {
        record.levelId = input.levelId;
        record.battles = [{ level: input.levelId, name: levelName }];
      }
      if (seriesKey !== series && !matching) {
        names.set(seriesKey, series);
        await write(namesFile, Object.fromEntries(names));
      }
      await write(file(added), record);
      return sendJson(req, res, 200, { id: added });
    });
  };
}

