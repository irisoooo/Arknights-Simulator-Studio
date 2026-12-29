/** 以屏幕锚点为原点，将界面投影到与战场地面平行的平面。 */
export function groundPlaneTransform(view, canvas, x, y) {
  const cam = view.debug.cam, rect = canvas.getBoundingClientRect();
  const roll = (cam.roll || 0) * Math.PI / 180, tilt = cam.tilt * Math.PI / 180;
  const c = Math.cos(roll), s = Math.sin(roll), g = Math.sin(tilt) / cam.focal();
  const dx = x - rect.left - cam.cx, dy = y - rect.top - cam.cy;
  const yaw = (cam.yaw || 0) * Math.PI / 180, cy = Math.cos(yaw), sy = Math.sin(yaw);
  const tiltCos = Math.cos(tilt);
  const wx = g * sy, wy = -g * cy;
  const xx = c * cy + s * tiltCos * sy - dx * wx;
  const xy = s * cy - c * tiltCos * sy - dy * wx;
  const yx = c * sy - s * tiltCos * cy - dx * wy;
  const yy = s * sy + c * tiltCos * cy - dy * wy;
  return `matrix3d(${xx},${xy},0,${wx},${yx},${yy},0,${wy},0,0,1,0,0,0,0,1)`;
}
