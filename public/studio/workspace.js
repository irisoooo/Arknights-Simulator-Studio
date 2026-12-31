import { setTerminalState, terminalReady } from '/sandbox/js/terminal-shell.js';
import { LEVEL_BYTES } from '/shared/level.js';

const $ = id => document.getElementById(id);
const modes = $('workspace-modes'), operations = $('workspace-operations'), campaigns = $('campaigns');
const seriesPanel = $('story-series'), stagePanel = $('story-stage');
const API = '/api/interlude-stories';
const routes = { operations: '#operations', manage: '#series-manage', series: '#story-series/', stage: '#story-stage/' };
const reorderButton = $('series-reorder'), orderStatus = $('series-order-status');
const stageList = $('series-stages');
const levelDialog = $('campaign-level-dialog'), levelForm = $('campaign-level-form');
const levelSeries = $('campaign-level-series'), levelSource = $('campaign-level-source');
const levelFile = $('campaign-level-file'), levelStatus = $('campaign-level-status');
const levelCancel = $('campaign-level-cancel'), levelSubmit = levelForm.querySelector('[type="submit"]');
let importedLevel, levelDialogVersion = 0;
let stories = null, loading, failure = '';
let ordering = false, moving = false;

const seriesRoute = (key, manage = false) => (manage ? routes.manage + '/' : routes.series) + encodeURIComponent(key);
const stageRoute = id => routes.stage + encodeURIComponent(id);
const renameDialog = $('series-rename-dialog'), renameForm = $('series-rename-form');
const renameInput = $('series-rename-name'), renameStatus = $('series-rename-status');
const renameCancel = $('series-rename-cancel'), renameSubmit = renameForm.querySelector('[type=submit]');
let renamingKey;
const decoding = value => { try { return decodeURIComponent(value); } catch { return ''; } };

function storyLink(href, title, detail = '') {
  const link = document.createElement('a');
  const heading = document.createElement('strong');
  link.className = 'workspace-link';
  link.href = href;
  heading.textContent = title;
  const arrow = document.createElement('span');
  arrow.textContent = '→'; arrow.setAttribute('aria-hidden', 'true');
  link.append(heading, arrow);
  if (detail) {
    const label = document.createElement('small');
    label.textContent = detail;
    link.append(label);
  }
  return link;
}

async function request(url = API, options = {}) {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || '关卡系列请求失败');
  return value;
}

function loadStories(refresh = false) {
  if (loading && !refresh) return loading;
  const task = request().then(value => {
    if (loading !== task) return;
    stories = value.stories; failure = '';
  }).catch(error => {
    if (loading === task) failure = error.message || '关卡系列读取失败';
  }).finally(() => {
    if (loading === task) { loading = null; render(); }
  });
  loading = task;
  return task;
}

function groupedStories() {
  const groups = new Map();
  for (const story of stories || []) {
    if (!story.inSeries) continue;
    if (!groups.has(story.seriesKey)) groups.set(story.seriesKey, []);
    groups.get(story.seriesKey).push(story);
  }
  return groups;
}

function renderSeries(entries, managing) {
  reorderButton.hidden = entries.length < 2 && !ordering;
  reorderButton.textContent = ordering ? '完成排序' : '调整顺序';
  reorderButton.setAttribute('aria-pressed', String(ordering));
  const rows = entries.map((story, i) => {
    const detail = story.battles.length > 1 ? story.battles.length + ' 场作战' : story.battles.length ? '' : '剧情';
    const link = storyLink(stageRoute(story.id), story.title, detail);
    if (!managing) return link;
    const row = document.createElement('div');
    row.className = 'series-order-row';
    row.dataset.storyId = story.id;
    const controls = document.createElement('div');
    controls.className = 'workspace-story-controls';
    if (ordering) {
      for (const direction of [-1, 1]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.direction = direction;
        button.textContent = direction < 0 ? '↑' : '↓';
        button.setAttribute('aria-label', (direction < 0 ? '上移' : '下移') + ' ' + story.title);
        button.disabled = i + direction < 0 || i + direction >= entries.length;
        button.onclick = () => moveStory(story, direction);
        controls.append(button);
      }
    } else {
      if (story.battles.length === 1 && story.battles[0].available) {
        const editLevel = document.createElement('a');
        editLevel.href = '/studio/level.html?level=' + encodeURIComponent(story.battles[0].level);
        editLevel.textContent = '编辑关卡';
        controls.append(editLevel);
      }
      const edit = document.createElement('a');
      edit.href = '/interlude/index.html?edit=' + encodeURIComponent(story.id);
      edit.target = '_top';
      edit.textContent = story.hasDialogue ? '编辑剧情' : '添加剧情';
      controls.append(edit);
      if (story.battles.length) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = '从系列移出关卡';
        remove.onclick = () => removeFromSeries(story, remove);
        controls.append(remove);
      }
    }
    row.append(link, controls);
    return row;
  });
  stageList.classList.toggle('is-ordering', managing);
  stageList.replaceChildren(...rows);
  if (!entries.length) stageList.textContent = failure || (stories ? '暂无关卡或剧情' : '正在读取系列…');
}

async function removeFromSeries(story, button) {
  const notice = story.hasDialogue ? '原关卡文件和剧情都会保留。' : '原关卡文件会保留。';
  if (!confirm('将「' + story.title + '」移出当前系列？' + notice)) return;
  button.disabled = true;
  try {
    await request(API + '/' + encodeURIComponent(story.id), { method: 'DELETE' });
    await loadStories(true);
    const entries = groupedStories().get(story.seriesKey);
    if (!entries?.length && location.hash === seriesRoute(story.seriesKey, true)) location.hash = routes.manage;
    else orderStatus.textContent = '已移出系列';
  } catch (error) { orderStatus.textContent = error.message; }
  finally { button.disabled = false; }
}

async function moveStory(story, direction) {
  if (moving) return;
  moving = true;
  const route = location.hash;
  orderStatus.textContent = '';
  try {
    if (loading) await loading;
    const value = await request(API, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: story.id, direction }),
    });
    stories = value.stories;
    render();
    if (location.hash === route && ordering) {
      orderStatus.textContent = '已保存顺序';
      const row = [...stageList.children].find(node => node.dataset.storyId === story.id);
      (row?.querySelector('[data-direction="' + direction + '"]:not(:disabled)') || row?.querySelector('button:not(:disabled)'))?.focus();
    }
  } catch (error) { if (location.hash === route) orderStatus.textContent = error.message; }
  finally { moving = false; }
}

reorderButton.onclick = () => { ordering = !ordering; orderStatus.textContent = ''; render(); };

function render() {
  const hash = location.hash;
  const managing = hash === routes.manage || hash.startsWith(routes.manage + '/');
  const inOperations = hash === routes.operations || hash === routes.manage;
  const inSeries = hash.startsWith(routes.series) || hash.startsWith(routes.manage + '/');
  const inStage = hash.startsWith(routes.stage);
  if (!inOperations && !inSeries && !inStage) {
    modes.hidden = false; operations.hidden = seriesPanel.hidden = stagePanel.hidden = true;
    setTerminalState('menu');
    return;
  }
  modes.hidden = true; operations.hidden = !inOperations; seriesPanel.hidden = !inSeries; stagePanel.hidden = !inStage;
  const groups = groupedStories();
  if (inOperations) {
    setTerminalState('menu', () => { location.hash = managing ? routes.operations : 'modes'; });
    $('operation-title').textContent = managing ? '管理系列' : '关卡模式';
    $('series-manage-link').hidden = managing;
    operations.querySelector('[data-campaign-level-import]').hidden = !managing;
    $('player-levels').hidden = managing;
    campaigns.replaceChildren(...Array.from(groups, ([key, entries]) => {
      const levels = entries.filter(entry => entry.battles.length).length;
      const stories = entries.filter(entry => entry.hasDialogue).length;
      const detail = [levels && levels + ' 关', stories && stories + ' 篇剧情'].filter(Boolean).join(' · ');
      return storyLink(seriesRoute(key, managing), entries[0].series, detail);
    }));
    if (!groups.size) campaigns.textContent = failure || (stories ? '暂无系列' : '正在读取系列…');
  } else if (inSeries) {
    const key = decoding(hash.slice(managing ? routes.manage.length + 1 : routes.series.length));
    const entries = groups.get(key) || [];
    const name = entries[0]?.series || key;
    setTerminalState('menu', () => { location.hash = managing ? routes.manage : routes.operations; });
    $('series-title').textContent = name;
    const seriesMode = $('manage-current-series');
    seriesMode.href = seriesRoute(key, !managing);
    seriesMode.textContent = managing ? '游玩此系列' : '管理系列';
    seriesMode.hidden = !entries.length;
    $('series-edit-actions').hidden = !managing || !entries.length;
    $('series-new-story').href = '/interlude/index.html?series=' + encodeURIComponent(name);
    $('series-rename').onclick = () => {
      renamingKey = key;
      renameInput.value = name;
      renameStatus.textContent = '';
      renameDialog.showModal();
      renameInput.select();
    };
    renderSeries(entries, managing);
  } else {
    const story = (stories || []).find(entry => entry.inSeries && entry.id === decoding(hash.slice(routes.stage.length)));
    const battles = $('stage-battles'), watch = $('stage-watch');
    setTerminalState('menu', () => { location.hash = story ? seriesRoute(story.seriesKey) : routes.operations; });
    $('stage-title').textContent = story?.title || '系列关卡';
    $('stage-series').textContent = story?.series || '';
    $('stage-status').textContent = story ? '' : failure || (stories ? '找不到该条目' : '正在读取系列…');
    watch.hidden = !story?.hasDialogue;
    battles.replaceChildren();
    if (story) {
      if (story.hasDialogue) watch.href = '/interlude/index.html?campaign=' + encodeURIComponent(story.id) + '&from=stage';
      for (const battle of story.battles) {
        const title = story.battles.length === 1 ? '编队' : '编队 · ' + battle.name;
        if (battle.available) battles.append(storyLink('/studio/play.html?level=' + encodeURIComponent(battle.level) + '&squad=1&seriesStage=' + encodeURIComponent(story.id), title));
        else {
          const unavailable = document.createElement('p');
          unavailable.textContent = '关卡文件缺失 · ' + battle.name;
          battles.append(unavailable);
        }
      }
    }
  }
  if (!stories && !failure) void loadStories();
}

renameCancel.onclick = () => renameDialog.close();
renameDialog.oncancel = event => { if (renameCancel.disabled) event.preventDefault(); };
renameForm.onsubmit = async event => {
  event.preventDefault();
  renameCancel.disabled = renameSubmit.disabled = true;
  try {
    const result = await request(API, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seriesKey: renamingKey, name: renameInput.value.trim() }),
    });
    stories = result.stories;
    renameDialog.close();
    render();
    orderStatus.textContent = '已保存系列名称';
  } catch (error) { renameStatus.textContent = error.message; }
  finally { renameCancel.disabled = renameSubmit.disabled = false; }
};

function fillSeries(input) {
  const groups = groupedStories();
  $('story-series-names').replaceChildren(...Array.from(groups.values(), entries => new Option(entries[0].series)));
  if (location.hash.startsWith(routes.manage + '/')) {
    const key = decoding(location.hash.slice(routes.manage.length + 1));
    input.value = groups.get(key)?.[0]?.series || '';
  }
}

async function loadLevelSources() {
  const [library, { LIBRARY_KEYS }] = await Promise.all([
    import('/level/js/level-store.js'), import('/sandbox/js/enemy-library.js'),
  ]);
  const context = { enemyKeys: LIBRARY_KEYS };
  const levels = await library.loadLevels(context);
  return { library, context, levels };
}

function showLevelFile() {
  const upload = !levelSource.value;
  $('campaign-level-file-field').hidden = levelFile.disabled = !upload;
  levelFile.required = upload;
}

async function openLevelDialog() {
  const version = ++levelDialogVersion;
  levelForm.reset();
  importedLevel = null;
  fillSeries(levelSeries);
  levelSource.replaceChildren(new Option('上传关卡 JSON', ''));
  levelStatus.textContent = '';
  levelSubmit.disabled = true;
  showLevelFile();
  levelDialog.showModal();
  try {
    const { levels, library } = await loadLevelSources();
    if (version !== levelDialogVersion || !levelDialog.open) return;
    for (const level of levels) levelSource.add(new Option('本机关卡 · ' + level.name, level.id));
    if (!levels.length && library.lastLevelsError()) levelStatus.textContent = library.lastLevelsError();
  } catch (error) {
    if (version === levelDialogVersion && levelDialog.open) levelStatus.textContent = error.message;
  } finally { if (version === levelDialogVersion) levelSubmit.disabled = false; }
}

for (const button of document.querySelectorAll('[data-campaign-level-import]')) button.onclick = openLevelDialog;
levelSource.onchange = showLevelFile;
levelCancel.onclick = () => levelDialog.close();
levelDialog.oncancel = event => { if (levelCancel.disabled) event.preventDefault(); };
levelForm.onsubmit = async event => {
  event.preventDefault();
  const series = levelSeries.value.trim();
  if (!series) { levelStatus.textContent = '请填写系列名称'; return; }
  const file = levelFile.files[0], source = levelSource.value;
  levelCancel.disabled = levelSubmit.disabled = true;
  levelStatus.textContent = '';
  try {
    let levelId = source;
    if (!levelId) {
      if (!file) throw new Error('请选择关卡 JSON');
      if (file.size > LEVEL_BYTES) throw new Error('关卡文件不能超过 512 KB');
      if (importedLevel?.file !== file) {
        const { library, context, levels } = await loadLevelSources();
        if (!levels.length && library.lastLevelsError()) throw new Error(library.lastLevelsError());
        const level = await library.importLevel(await file.text(), context, { mode: 'reuse' });
        importedLevel = { file, id: level.id };
      }
      levelId = importedLevel.id;
    }
    const { id } = await request(API, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ series, levelId }),
    });
    levelDialog.close();
    await loadStories(true);
    const entry = stories?.find(story => story.id === id);
    if (entry) {
      location.hash = seriesRoute(entry.seriesKey, true);
      orderStatus.textContent = '关卡已加入系列';
    }
  } catch (error) {
    levelStatus.textContent = !source && importedLevel?.file === file ? '关卡已保存。加入系列失败 · ' + error.message : error.message;
  } finally { levelCancel.disabled = levelSubmit.disabled = false; }
};

window.addEventListener('hashchange', () => {
  ordering = false; orderStatus.textContent = '';
  render();
  if (stories && modes.hidden) void loadStories();
  if (window.frameElement?.name === 'simulator-workspace') {
    parent.arksimMenuAudio?.syncLocation(location.href, document.title);
  }
});
window.addEventListener('pageshow', event => { if (event.persisted && modes.hidden && stories) void loadStories(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && modes.hidden && stories) void loadStories();
});
render();
terminalReady();
