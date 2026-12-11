import { describe, expect, it } from 'vitest';
import {
  applyOrientation,
  invertOrientation,
  ORIENTATIONS,
} from '../src/core/orientation';

const SIZES = [19, 9, 13];

describe('朝向变换（二面体群 D4）', () => {
  it('每个朝向与其逆复合后为恒等', () => {
    for (const n of SIZES) {
      for (const code of ORIENTATIONS) {
        const inv = invertOrientation(code);
        for (let x = 0; x < n; x++) {
          for (let y = 0; y < n; y++) {
            const p = { x, y };
            expect(applyOrientation(inv, applyOrientation(code, p, n), n)).toEqual(p);
            expect(applyOrientation(code, applyOrientation(inv, p, n), n)).toEqual(p);
          }
        }
      }
    }
  });

  it('每个朝向都是全盘置换（双射）', () => {
    for (const code of ORIENTATIONS) {
      const seen = new Set<string>();
      for (let x = 0; x < 19; x++) {
        for (let y = 0; y < 19; y++) {
          const q = applyOrientation(code, { x, y }, 19);
          expect(q.x).toBeGreaterThanOrEqual(0);
          expect(q.x).toBeLessThan(19);
          expect(q.y).toBeGreaterThanOrEqual(0);
          expect(q.y).toBeLessThan(19);
          seen.add(`${q.x},${q.y}`);
        }
      }
      expect(seen.size).toBe(361);
    }
  });

  it('角点与边点映射符合定义', () => {
    const n = 19;
    expect(applyOrientation('N', { x: 0, y: 0 }, n)).toEqual({ x: 0, y: 0 });
    expect(applyOrientation('R', { x: 0, y: 0 }, n)).toEqual({ x: 18, y: 0 });
    expect(applyOrientation('RR', { x: 0, y: 0 }, n)).toEqual({ x: 18, y: 18 });
    expect(applyOrientation('RRR', { x: 0, y: 0 }, n)).toEqual({ x: 0, y: 18 });
    expect(applyOrientation('FX', { x: 0, y: 0 }, n)).toEqual({ x: 18, y: 0 });
    expect(applyOrientation('FY', { x: 0, y: 0 }, n)).toEqual({ x: 0, y: 18 });
    expect(applyOrientation('FD', { x: 2, y: 5 }, n)).toEqual({ x: 5, y: 2 });
    expect(applyOrientation('FA', { x: 0, y: 0 }, n)).toEqual({ x: 18, y: 18 });
  });

  it('旋转四次回到原位，翻转两次回到原位', () => {
    let p = { x: 3, y: 7 };
    for (let i = 0; i < 4; i++) p = applyOrientation('R', p, 19);
    expect(p).toEqual({ x: 3, y: 7 });
    for (const code of ['FX', 'FY', 'FD', 'FA'] as const) {
      const q = applyOrientation(code, applyOrientation(code, { x: 4, y: 11 }, 19), 19);
      expect(q).toEqual({ x: 4, y: 11 });
    }
  });
});
