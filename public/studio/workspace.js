import { setTerminalState, terminalReady } from '/sandbox/js/terminal-shell.js';
import { parseStory } from '/shared/interlude.js';
import { LEVEL_BYTES } from '/shared/level.js';
import { openStoryFile } from '/interlude/story-file.js';

const $ = id => document.getElementById(id);
const modes = $('workspace-modes'), operations = $('workspace-operations'), campaigns = $('campaigns');
const seriesPanel = $('story-series'), stagePanel = $('story-stage');
const dialog = $('story-import-dialog'), form = $('story-import-form');
const seriesInput = $('story-import-series'), importStatus = $('story-import-status');
const API = '/api/interlude-stories';
const routes = { operations: '#operations', series: '#story-series/', stage: '#story-stage/' };
const reorderButton = $('series-reorder'), orderStatus = $('series-order-status');
const stageReplace = $('stage-replace'), stageList = $('series-stages');
const levelDialog = $('campaign-level-dialog'), levelForm = $('campaign-level-form');
const levelSeries = $('campaign-level-series'), levelSource = $('campaign-level-source');
const levelFile = $('campaign-level-file'), levelStatus = $('campaign-level-status');
const levelCancel = $('campaign-level-cancel'), levelSubmit = levelForm.querySelector('[type="submit"]');
let importedLevel, levelDialogVersion = 0;
let stories = null, loading, failure = '';
let ordering = false, moving = false, updatingStory = null;

const seriesRoute = name => routes.series + encodeURIComponent(name);
const stageRoute = id => routes.stage + encodeURIComponent(id);
const decoding = value => { try { return decodeURIComponent(value); } catch { return ''; } };

function storyLink(href, title, detail = '', top = false) {
  const link = document.createElement('a');
  const heading = document.createElement('strong');
  link.className = 'workspace-link';
  link.href = href;
  if (top) link.target = '_top';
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
  if (!response.ok) throw new Error(value.error || '剧情库请求失败');
  return value;
}

function loadStories(refresh = false) {
  if (loading && !refresh) return loading;
  const task = request().then(value => {
    if (loading !== task) return;
    stories = value.stories; failure = '';
  }).catch(error => {
    if (loading === task) failure = error.message || '剧情库读取失败';
  }).finally(() => {
    if (loading === task) { loading = null; render(); }
  });
  loading = task;
  return task;
}

function groupedStories() {
  const groups = new Map();
  for (const story of stories || []) {
    if (!groups.has(story.series)) groups.set(story.series, []);
    groups.get(story.series).push(story);
  }
  return groups;
}

function renderSeries(entries) {
  reorderButton.hidden = entries.length < 2 && !ordering;
  reorderButton.textContent = ordering ? '完成排序' : '调整顺序';
  reorderButton.setAttribute('aria-pressed', String(ordering));
  const rows = entries.map((story, i) => {
    const link = storyLink(stageRoute(story.id), story.title, story.battles.length ? story.battles.length + ' 场作战' : '剧情');
    if (!ordering) return link;
    const row = document.createElement('div');
    row.className = 'series-order-row';
    row.dataset.storyId = story.id;
    const controls = document.createElement('div');
    controls.className = 'workspace-story-controls';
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
    row.append(link, controls);
    return row;
  });
  stageList.classList.toggle('is-ordering', ordering);
  stageList.replaceChildren(...rows);
  if (!entries.length) stageList.textContent = failure || (stories ? '暂无关卡' : '正在读取关卡…');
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
  const inOperations = hash === routes.operations;
  const inSeries = hash.startsWith(routes.series), inStage = hash.startsWith(routes.stage);
  if (!inOperations && !inSeries && !inStage) {
    modes.hidden = false; operations.hidden = seriesPanel.hidden = stagePanel.hidden = true;
    setTerminalState('menu');
    return;
  }
  modes.hidden = true; operations.hidden = !inOperations; seriesPanel.hidden = !inSeries; stagePanel.hidden = !inStage;
  const groups = groupedStories();
  if (inOperations) {
    setTerminalState('menu', () => { location.hash = 'modes'; });
    campaigns.replaceChildren(...Array.from(groups, ([name, entries]) => storyLink(seriesRoute(name), name, entries.length + ' 关')));
    if (!groups.size) campaigns.textContent = failure || (stories ? '暂无剧情系列' : '正在读取剧情关卡…');
  } else if (inSeries) {
    const name = decoding(hash.slice(routes.series.length));
    const entries = groups.get(name) || [];
    setTerminalState('menu', () => { location.hash = routes.operations; });
    $('series-title').textContent = name;
    renderSeries(entries);
  } else {
    const story = (stories || []).find(entry => entry.id === decoding(hash.slice(routes.stage.length)));
    const watch = $('stage-watch'), battles = $('stage-battles'), remove = $('stage-remove');
    setTerminalState('menu', () => { location.hash = story ? seriesRoute(story.series) : routes.operations; });
    $('stage-title').textContent = story?.title || '剧情关卡';
    $('stage-series').textContent = story?.series || '';
    $('stage-status').textContent = story ? '' : failure || (stories ? '找不到这段剧情' : '正在读取剧情…');
    watch.hidden = !story || story.hasDialogue === false;
    remove.hidden = stageReplace.hidden = !story;
    battles.replaceChildren();
    if (story) {
      watch.href = '/interlude/index.html?campaign=' + encodeURIComponent(story.id);
      stageReplace.textContent = story.hasDialogue === false ? '导入剧情' : '更新剧情';
      remove.textContent = '移出系列';
      stageReplace.onclick = () => editStory(story);
      for (const battle of story.battles) {
        const title = story.battles.length === 1 ? '编队' : '编队 · ' + battle.name;
        battles.append(storyLink('/studio/play.html?level=' + encodeURIComponent(battle.level) + '&squad=1&story=' + encodeURIComponent(story.id), title));
      }
      remove.onclick = async () => {
        if (!confirm('从系列移出「' + story.title + '」？')) return;
        remove.disabled = true;
        try {
          await request(API + '/' + encodeURIComponent(story.id), { method: 'DELETE' });
          stories = stories.filter(entry => entry.id !== story.id);
          location.hash = stories.some(entry => entry.series === story.series) ? seriesRoute(story.series) : routes.operations;
          void loadStories(true);
        } catch (error) { $('stage-status').textContent = error.message; }
        finally { remove.disabled = false; }
      };
    }
  }
  if (!stories && !failure) void loadStories();
}

function fillSeries(input) {
  $('story-series-names').replaceChildren(...Array.from(groupedStories().keys(), name => new Option(name, name)));
  if (location.hash.startsWith(routes.series)) input.value = decoding(location.hash.slice(routes.series.length));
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
    location.hash = stageRoute(id);
    await loadStories(true);
  } catch (error) {
    levelStatus.textContent = !source && importedLevel?.file === file ? '关卡已保存。加入系列失败 · ' + error.message : error.message;
  } finally { levelCancel.disabled = levelSubmit.disabled = false; }
};

function editStory(story = null) {
  form.reset();
  updatingStory = story;
  importStatus.textContent = '';
  $('story-import-title').textContent = story?.hasDialogue === false ? '为「' + story.title + '」导入剧情' : story ? '更新「' + story.title + '」' : '导入剧情';
  form.querySelector('[type="submit"]').textContent = story ? '更新' : '导入';
  $('story-import-series-field').hidden = seriesInput.disabled = !!story;
  fillSeries(seriesInput);
  dialog.showModal();
}

for (const button of document.querySelectorAll('[data-story-import]')) button.onclick = () => editStory();
const cancelImport = $('story-import-cancel');
cancelImport.onclick = () => dialog.close();
dialog.oncancel = event => { if (cancelImport.disabled) event.preventDefault(); };
form.onsubmit = async event => {
  event.preventDefault();
  const submit = event.submitter || form.querySelector('[type="submit"]');
  const story = updatingStory;
  const series = story?.series || seriesInput.value.trim();
  if (!series) { importStatus.textContent = '请填写系列名称'; return; }
  submit.disabled = cancelImport.disabled = true;
  try {
    const book = parseStory(await openStoryFile($('story-import-file').files[0]));
    const url = story ? API + '/' + encodeURIComponent(story.id) : API;
    const { id } = await request(url, {
      method: story ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ series, book }),
    });
    dialog.close();
    location.hash = stageRoute(id);
    await loadStories(true);
    if (story && location.hash === stageRoute(id) && !failure) $('stage-status').textContent = '剧情已更新';
  } catch (error) { importStatus.textContent = error.message; }
  finally { submit.disabled = cancelImport.disabled = false; }
};

window.addEventListener('hashchange', () => {
  ordering = false; orderStatus.textContent = '';
  render();
  if (window.frameElement?.name === 'simulator-workspace') {
    parent.arksimMenuAudio?.syncLocation(location.href, document.title);
  }
});
window.addEventListener('pageshow', event => { if (event.persisted && stories) void loadStories(); });
render();
terminalReady();
