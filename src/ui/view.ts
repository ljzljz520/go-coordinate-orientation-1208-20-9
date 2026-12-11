import { applyOrientation, invertOrientation, type OrientationCode, type Point } from '../core/orientation';

export interface BoardGeometry {
  size: number;
  cssSize: number;
  padding: number;
}

export function cellOf(g: BoardGeometry): number {
  return (g.cssSize - 2 * g.padding) / (g.size - 1);
}

/** 实盘坐标 → 屏幕像素（先按视向旋转，再落到画布）。 */
export function realToScreen(p: Point, view: OrientationCode, g: BoardGeometry): Point {
  const q = applyOrientation(view, p, g.size);
  const c = cellOf(g);
  return { x: g.padding + q.x * c, y: g.padding + q.y * c };
}

/** 屏幕像素 → 实盘坐标；离交点太远返回 null。 */
export function screenToReal(
  s: Point,
  view: OrientationCode,
  g: BoardGeometry,
  tolerance = 0.45,
): Point | null {
  const c = cellOf(g);
  const fx = (s.x - g.padding) / c;
  const fy = (s.y - g.padding) / c;
  const qx = Math.round(fx);
  const qy = Math.round(fy);
  if (qx < 0 || qy < 0 || qx >= g.size || qy >= g.size) return null;
  if (Math.abs(fx - qx) > tolerance || Math.abs(fy - qy) > tolerance) return null;
  return applyOrientation(invertOrientation(view), { x: qx, y: qy }, g.size);
}
