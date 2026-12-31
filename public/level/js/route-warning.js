import { routeOf, routePolyline } from './level-model.js';

// Use the same obstacle-aware polyline as the timeline. The simulation clock also covers pauses and seeking.
export function routeWarnings(level, time) {
  const result = [], seen = new Set();
  for (const spawn of level?.spawns || []) {
    if (!spawn.route) continue;
    const start = Math.max(0, spawn.at - 2.4), elapsed = time - start;
    if (elapsed < 0 || elapsed >= 2.4) continue;
    const route = routeOf(level, spawn);
    if (!route || seen.has(route)) continue;
    const path = routePolyline(level, spawn);
    if (path.length < 2) continue;
    seen.add(route);
    const distances = [0];
    for (let i = 1; i < path.length; ++i) {
      distances.push(distances[i-1] + Math.hypot(path[i][0]-path[i-1][0], path[i][1]-path[i-1][1]));
    }
    const length = distances.at(-1);
    if (!length) continue;
    const tail = Math.min(3, length * .4), end = (length + tail) * elapsed / 2.4 + .08;
    const line = [];
    for (let i = 1; i < path.length; ++i) {
      const a = distances[i-1], b = distances[i];
      if (b <= a || b < end-tail || a > end) continue;
      const at = d => path[i-1].map((x, j) => x + (path[i][j]-x) * (d-a) / (b-a));
      if (!line.length) line.push(at(Math.max(a, end-tail)));
      line.push(at(Math.min(b, end)));
    }
    if (line.length) result.push({ line, flying: route.motion === 'FLY' });
  }
  return result;
}

export function drawRouteWarnings(ctx, warnings, project) {
  if (!warnings.length) return;
  ctx.save();
  ctx.strokeStyle = '#ff3634'; ctx.shadowColor = '#ff1e13'; ctx.shadowBlur = 9;
  ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const { line, flying } of warnings) {
    ctx.beginPath();
    let p;
    for (const [r, c] of line) {
      p = project(c, r, flying ? .86 : .06);
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.fillStyle = '#ffe7d7'; ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI*2); ctx.fill();
  }
  ctx.restore();
}
