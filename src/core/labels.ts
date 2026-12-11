import type { Point } from './orientation';

const KGS_COLUMNS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'; // 按惯例跳过 I

/** 人类可读的盘面标签，如 Q4、T16。 */
export function kgsLabel(p: Point, size: number): string {
  return `${KGS_COLUMNS[p.x] ?? '?'}${size - p.y}`;
}

/** 谱面记录坐标的双字母记号，如 pd、ab。 */
export function kifuToken(p: Point): string {
  return String.fromCharCode(97 + p.x) + String.fromCharCode(97 + p.y);
}
