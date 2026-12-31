// node tools/exercise-cold-fx.mjs [sandbox|level]，需要本地素材与 Chrome，可用 CHROME_PATH 指定浏览器。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launch } from 'puppeteer-core';
import { startSandboxServer } from '../server/sandbox/index.js';

const modes = process.argv[2] ? [process.argv[2]] : ['sandbox', 'level'];
const ids = ['chess_char_6_06_a', 'chess_char_4_16_a'];
const html = (await readFile(new URL('../public/studio/console.html', import.meta.url), 'utf8'))
  .replace(/<script[^>]+src="\/sandbox\/js\/(?:map-picker|terminal-navigation)\.js"><\/script>/g, '');
const server = await startSandboxServer({ port: 0, host: '127.0.0.1', quiet: true });
const origin = 'http://127.0.0.1:' + server.port;
let browser;
try {
  browser = await launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    headless: true, args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    defaultViewport: { width: 1440, height: 920 },
  });
  for (const mode of modes) {
    assert.ok(['sandbox', 'level'].includes(mode));
    const context = await browser.createBrowserContext();
    try { await check(await context.newPage(), mode); } finally { await context.close(); }
  }
} finally {
  await browser?.close();
  await server.close();
}

async function check(page, mode) {
  const errors = [], gate = Promise.withResolvers();
  let stunRequests = 0;
  page.on('pageerror', error => errors.push(error.message));
  await page.setCacheEnabled(false);
  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = new URL(req.url()), path = url.pathname;
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin) return req.abort();
    if (path.startsWith('/music/')) return req.abort();
    if (path === '/studio/console.html') return req.respond({ status: 200, contentType: 'text/html', body: html });
    if (path.endsWith('/fx/index.json')) return gate.promise.then(() => req.continue()).catch(() => {});
    if (path.includes('/fx/prefabs/buff_stun.') && ++stunRequests === 1) return req.respond({ status: 503, body: '' });
    return req.continue();
  });
  await page.goto(origin + '/studio/console.html');
  await page.evaluate(async ({ mode, ids }) => {
    const { bootSandbox } = await import('/sandbox/js/controller.js');
    const { newSandbox, activateSave } = await import('/sandbox/js/save-slots.js');
    const { newLevel } = await import('/shared/level.js');
    const { session } = await import('/sandbox/js/session.js');
    const field = await import('/sandbox/js/field-view.js');
    document.getElementById('start').remove();
    const doc = { ...newSandbox(), squad: ids, skillSelections: { [ids[0]]: 2, [ids[1]]: 1 } };
    const level = { ...newLevel(), stage: doc.stage };
    if (mode === 'sandbox') activateSave(doc);
    await bootSandbox({ run: mode === 'sandbox' ? null : {
      levelId: level.id, levelName: level.name, level, moduleSelections: {},
      document: { ...doc, meta: level.meta, levelName: level.name, spawns: [] },
    } });
    const driver = session.driver(), trace = [], events = [];
    driver.pause();
    if (mode === 'level') { session.account().dp = 99; driver.refresh(); }
    const take = driver.battle.drainEvents.bind(driver.battle);
    driver.battle.drainEvents = () => { const batch = take(); events.push(...batch); return batch; };
    field.view.debug.setBattleFxTrace(e => trace.push(e));
    window.probe = { session, driver, view: field.view, trace, events };
  }, { mode, ids });

  for (const [index, id] of ids.entries()) {
    await page.click('.ocard[data-id="' + id + '"]');
    await page.waitForFunction(id => document.querySelector('.ocard.is-on')?.dataset.id === id, {}, id);
    const point = await page.evaluate(row => {
      const { ctx, cam } = probe.view.debug, rect = document.querySelector('#hud-canvas').getBoundingClientRect();
      const p = cam.project(6, row, ctx.heightAt(6, row));
      return [rect.left + p.x, rect.top + p.y];
    }, 12 - index);
    await page.mouse.click(...point);
    await page.waitForSelector('.fwheel', { visible: true });
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.waitForFunction(id => probe.session.allies().some(u => u.defId === id && u.deployed && u.alive), {}, id);
  }
  const indexed = await page.evaluate(() => {
    const { session, driver, view } = probe;
    driver.step(30);
    const mods = { hpMul: 300, atkMul: 0 };
    probe.caster = session.spawnEnemy('enemy_1209_sfden', { pos: [9, 14], mods });
    const e = probe.enemy = session.spawnEnemy('enemy_1000_gopro_2', { pos: [10, 4], mods });
    const source = session.allies().find(u => u.alive);
    for (const key of ['stun', 'tremble', 'fear', 'bind']) e.b.applyStatus(e, key, { duration: 3, source });
    driver.refresh();
    return !!view.debug.wiring.idx;
  });
  assert.equal(indexed, false);
  gate.resolve();
  await page.waitForFunction(() => probe.view.debug.wiring.idx &&
    [...probe.view.debug.views.values()].filter(v => v.info.kind === 'op').every(v => v.spineReady));
  const result = await page.evaluate(async id => {
    const { session, driver, trace, events, enemy, caster, view } = probe;
    const step = async n => { for (let i = 0; i < n; ++i) { driver.step(); await new Promise(requestAnimationFrame); } };
    const unit = session.allies().find(u => u.defId === id && u.alive);
    const actor = view.debug.views.get(unit.id).actor, atk = unit.s.atk;
    const drawn = u => trace.filter(e => e.stage === 'drawn' && (!u || e.unit === u.id)).map(e => e.key);
    await step(16);
    const statuses = drawn(enemy);
    session.spawnEnemy('enemy_1000_gopro_2', { pos: [12, 7], mods: { hpMul: 300, atkMul: 0 } });
    unit.skill.gainSp(unit.skill.spCost, 'init');
    unit.skill.activate('manual');
    driver.refresh();
    await step(102);
    const active = unit.skill.active && actor.skillOn && unit.s.atk > atk;
    await step(48);
    return { active, statuses, drawn: drawn(), caster: drawn(caster),
      expired: enemy.alive && !view.debug.views.get(enemy.id)?.statuses?.has('stun'),
      hit: events.some(e => e[0] === 'dmg' && e[5]?.source === unit.id && e[5]?.skill === 'skchr_pepe_3') };
  }, ids[0]);
  assert.deepEqual(errors, []);
  assert.ok(stunRequests >= 2);
  for (const key of ['buff_stun', 'common_root_01', 'common_buff_fear', 'common_disarm_01']) {
    assert.ok(result.statuses.includes(key), mode + ' 首次状态未绘制 ' + key);
  }
  assert.ok(result.expired);
  assert.ok(result.drawn.includes('pepe_birth_01'));
  assert.ok(result.drawn.some(k => k.startsWith('texas2_skill_02')));
  assert.ok(result.caster.includes('enemy_sfden_skill_range_01'));
  assert.ok(result.active && result.hit);
  console.log(mode + ' 入场、落地开技、首次异常状态、敌方施法和起手后伤害通过');
}
