import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseStory } from '../../shared/interlude.js';
import { sendJson } from '../http/common.js';

const ENDPOINT = '/api/interlude-stories';
const ID = /^[a-f0-9-]{36}$/i;
const fail = (req, res, status, error) => sendJson(req, res, status, { error });
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));

export function createStoryApi({ directory, readBody, readLevels }) {
  const file = id => path.join(directory, id + '.json');
  const orderFile = path.join(directory, 'series-order.json');
  let pending = Promise.resolve();

  async function read(id) {
    const value = await readJson(file(id));
    return { series: value.series || '未归类', addedAt: value.addedAt || 0, levelId: value.levelId, book: parseStory(value.book ?? value) };
  }

  async function readOrders() {
    try { return new Map(Object.entries(await readJson(orderFile))); }
    catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
  }

  async function list(orders) {
    const names = await fs.readdir(directory).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const stories = [];
    for (const name of names) {
      const id = name.slice(0, -5);
      if (!name.endsWith('.json') || !ID.test(id)) continue;
      try {
        const { series, addedAt, levelId, book } = await read(id);
        const battles = book.nodes.filter(node => node.type === 'battle')
          .map(({ level, name }) => ({ level, name }));
        stories.push({ id, series, addedAt, levelId, title: book.title, hasDialogue: book.nodes.some(node => node.type === 'line'), battles });
      } catch { /* 损坏的剧本独立跳过。 */ }
    }
    const groups = new Map();
    stories.sort((a, b) => a.addedAt - b.addedAt || a.title.localeCompare(b.title, 'zh-CN'));
    for (const story of stories) {
      if (!groups.has(story.series)) groups.set(story.series, []);
      groups.get(story.series).push(story);
    }
    for (const [series, group] of groups) {
      if (!Array.isArray(orders.get(series))) continue;
      const rank = new Map(orders.get(series).map((id, i) => [id, i]));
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

  function validatedBook(value, available) {
    const book = parseStory(value);
    if (!book.title.trim()) throw Error('请填写篇名');
    if (book.nodes.some(node => node.type === 'battle' && !available.has(node.level))) {
      throw Error('请为所有作战节点绑定已保存的关卡');
    }
    return book;
  }

  return async function handleStory(req, res, pathname) {
    const collection = pathname === ENDPOINT;
    const id = collection ? null : pathname.slice(ENDPOINT.length + 1);
    if (!collection && !ID.test(id)) return fail(req, res, 404, '剧情不存在');
    if (['GET', 'HEAD'].includes(req.method)) {
      try {
        return sendJson(req, res, 200, collection ? { stories: await list(await readOrders()) } : await read(id));
      } catch (error) {
        if (error.code === 'ENOENT') return fail(req, res, 404, '剧情不存在');
        throw error;
      }
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') return fail(req, res, 403, '请在关卡模式中管理剧情');

    if (!collection && req.method === 'DELETE') {
      return mutate(async () => {
        try {
          const { series } = await read(id);
          const orders = await readOrders();
          if (Array.isArray(orders.get(series))) {
            const ids = orders.get(series).filter(entry => entry !== id);
            if (ids.length < 2) orders.delete(series);
            else orders.set(series, ids);
            await write(orderFile, Object.fromEntries(orders));
          }
          await fs.unlink(file(id));
          return sendJson(req, res, 200, { ok: true });
        } catch (error) {
          if (error.code === 'ENOENT') return fail(req, res, 404, '剧情不存在');
          throw error;
        }
      });
    }

    if (collection && req.method === 'PATCH') {
      let move;
      try {
        move = JSON.parse(await readBody(req, 1024));
        if (!ID.test(move?.id) || ![-1, 1].includes(move.direction)) throw Error('关卡排序参数无效');
      } catch (error) { return fail(req, res, 400, error.message); }
      return mutate(async () => {
        const orders = await readOrders();
        const stories = await list(orders);
        const story = stories.find(entry => entry.id === move.id);
        if (!story) return fail(req, res, 404, '剧情不存在');
        const ids = stories.filter(entry => entry.series === story.series).map(entry => entry.id);
        const at = ids.indexOf(move.id), to = at + move.direction;
        if (to >= 0 && to < ids.length) {
          [ids[at], ids[to]] = [ids[to], ids[at]];
          orders.set(story.series, ids);
          await write(orderFile, Object.fromEntries(orders));
        }
        return sendJson(req, res, 200, { stories: await list(orders) });
      });
    }

    const importing = collection && req.method === 'POST', updating = !collection && req.method === 'PUT';
    if (!importing && !updating) return fail(req, res, 405, '操作不可用');
    let series, input;
    try {
      input = JSON.parse(await readBody(req, 8_388_608));
      if (importing) {
        series = typeof input.series === 'string' ? input.series.trim() : '';
        if (!series || series.length > 40) throw Error('系列名称须为 1–40 字');
      }
    } catch (error) { return fail(req, res, 400, error.message); }

    return mutate(async () => {
      const destination = id || randomUUID();
      let metadata = { series, addedAt: Date.now() };
      let book = input?.book;
      if (updating) {
        try {
          const previous = await read(id);
          metadata = { series: previous.series, addedAt: previous.addedAt, levelId: previous.levelId };
        } catch (error) {
          if (error.code === 'ENOENT') return fail(req, res, 404, '剧情不存在');
          throw error;
        }
      }
      const levels = (await readLevels()).filter(({ level }) => typeof level?.id === 'string');
      const available = new Map(levels.map(({ file: levelFile, level }) => [level.id, levelFile.slice(0, -5)]));
      try {
        if (importing && Object.hasOwn(input, 'levelId')) {
          const level = input.levelId, name = available.get(level);
          if (!name) throw Error('请选择本机关卡库中的关卡');
          const existing = (await list(new Map())).find(entry => entry.series === series && entry.levelId === level);
          if (existing) return sendJson(req, res, 200, { id: existing.id });
          metadata.levelId = level;
          book = { version: 1, title: name, nodes: [{ type: 'battle', level, name }] };
        }
        if (updating && metadata.levelId) {
          book = parseStory(book);
          const level = metadata.levelId, name = available.get(level);
          if (!name) throw Error('原关卡已移出关卡库');
          if (!book.nodes.some(node => node.type === 'battle' && node.level === level)) {
            book.nodes.push({ type: 'battle', level, name });
          }
        }
        book = validatedBook(book, available);
      } catch (error) { return fail(req, res, 400, error.message); }
      await write(file(destination), { ...metadata, book });
      return sendJson(req, res, 200, { id: destination });
    });
  };
}
