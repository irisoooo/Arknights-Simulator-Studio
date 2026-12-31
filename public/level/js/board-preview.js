import { assets } from '../../js/assets.js';
import { data } from '../../js/data.js';
import { createFieldView } from '../../js/render/app.js';
import { ROWS, COLS, stageBounds } from '../../sandbox/js/battlefield.js';
import { drawRouteWarnings } from './route-warning.js';

export class BoardPreview {
  constructor(host, getLevel, onTile, names) {
    this.host = host;
    this.getLevel = getLevel;
    this.names = names;
    this.walkers = []; this.warnings = [];
    this.abort = new AbortController();
    host.innerHTML = `<div class="lv-scene"></div><canvas class="lv-scene-overlay"></canvas>
      <span class="lv-scene-label">正在加载 3D 地图…</span>
      <button type="button" class="lv-btn lv-scene-lighting is-on" aria-label="编辑照明" aria-pressed="true" hidden>编辑照明</button>`;
    this.canvas = host.querySelector('.lv-scene-overlay');
    this.label = host.querySelector('.lv-scene-label');
    this.lighting = host.querySelector('.lv-scene-lighting');
    this.lighting.onclick = () => {
      const enabled = this.lighting.getAttribute('aria-pressed') !== 'true';
      this.lighting.setAttribute('aria-pressed', String(enabled));
      this.lighting.classList.toggle('is-on', enabled);
      this.lighting.textContent = enabled ? '编辑照明' : '实战照明';
      this.view?.setEditorLighting(enabled);
    };
    this.observer = new ResizeObserver(() => this.refresh());
    this.observer.observe(host);
    this.open(onTile).catch(err => {
      if (this.abort.signal.aborted) return;
      this.label.textContent = '3D 预览加载失败';
      console.warn('[level] preview failed', err);
    });
  }
  async open(onTile) {
    const { signal } = this.abort;
    const view = await createFieldView(this.host.querySelector('.lv-scene'), {
      data, assets, board: '3d', editorLighting: true, signal, settings: { officialFx: 'off', quality: 'high', damageNumbers: false },
    });
    if (signal.aborted) { view.destroy(); return; }
    this.view = view;
    view.setBoardArea([{ r0: 0, r1: ROWS-1, c0: 0, c1: COLS-1 }]);
    const ok = await view.setBoardMode('3d');
    if (signal.aborted) return;
    this.label.textContent = ok ? '3D 预览' : '当前设备使用平面预览';
    this.lighting.hidden = !ok;
    view.on('tileClick', ({row, col}) => onTile([row, col]));
    this.ready = true;
    this.refresh();
  }
  refresh() {
    if (!this.ready || this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const { stage, id } = this.getLevel(), view = this.view;
      const rect = stageBounds(stage, stage.rect);
      if (stage !== this.stage) {
        this.stage = stage;
        view.setStage({ ...stage, id });
      }
      const area = JSON.stringify(stage.rect);
      if (this.area !== area) {
        view.enterBattle({ fieldId: 'preview', prep: true, rect: stage.rect, units: [] });
        this.area = area;
      }
      const fit = [this.host.clientWidth, this.host.clientHeight, JSON.stringify(rect)].join(':');
      if (fit !== this.fit) {
        view.setCamera('normal', { rect, fit: true, tilt: 30, zoom: 1, instant: true,
          padding: { top: 36, bottom: 22, left: 20, right: 20 } });
        this.fit = fit;
      }
      this.draw();
    });
  }
  show(walkers, warnings) {
    this.walkers = walkers;
    this.warnings = warnings;
    if (this.ready) this.draw();
  }
  draw() {
    const canvas = this.canvas, ctx = canvas.getContext('2d');
    const w = this.host.clientWidth, h = this.host.clientHeight, scale = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w*scale) || canvas.height !== Math.round(h*scale)) {
      canvas.width = Math.round(w*scale); canvas.height = Math.round(h*scale);
    }
    ctx.setTransform(scale,0,0,scale,0,0); ctx.clearRect(0,0,w,h);
    const project = (c,r,z) => this.view.debug.cam.project(c,r,z);
    drawRouteWarnings(ctx, this.warnings, project);
    for (const {pos:[r,c],spawn} of this.walkers) {
      const rec = this.names[spawn.enemy];
      const p = project(c,r,rec?.fly ? .85 : .08);
      ctx.fillStyle = '#ffba52'; ctx.strokeStyle = '#221d18'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x,p.y,5,0,Math.PI*2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      const name = rec?.short || spawn.enemy;
      ctx.strokeText(name,p.x,p.y-9); ctx.fillText(name,p.x,p.y-9);
    }
  }
  destroy() {
    this.abort.abort(); this.observer.disconnect(); cancelAnimationFrame(this.raf);
    this.view?.destroy(); this.host.replaceChildren();
  }
}
