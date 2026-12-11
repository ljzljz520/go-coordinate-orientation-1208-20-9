import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { KifuParser } from '../src/core/parser';
import { createBoard, type Ctx2D } from '../src/ui/board';
import { generateRecord, splitEvery } from './helpers';

function stubCtx(): Ctx2D {
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    clearRect() {},
    fillRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    arc() {},
    fill() {},
  };
}

describe('性能验收', () => {
  it('收流吞吐 ≥ 3 MiB/s（双核基线）', () => {
    const text = generateRecord(500_000);
    const bytes = new TextEncoder().encode(text).length;
    const parser = new KifuParser();
    const game = new Game();
    const t0 = performance.now();
    for (const chunk of splitEvery(text, 65536)) {
      for (const ev of parser.feed(chunk)) game.apply(ev);
    }
    parser.end();
    const dt = (performance.now() - t0) / 1000;
    const mib = bytes / 1048576;
    const rate = mib / dt;
    console.log(
      `收流吞吐：${rate.toFixed(1)} MiB/s（${mib.toFixed(1)} MiB / ${dt.toFixed(2)} s，${game.moveCount} 手）`,
    );
    expect(game.moveCount).toBe(500_000);
    expect(rate).toBeGreaterThanOrEqual(3);
  });

  it('转盘切换到棋盘可交互 < 70 ms', () => {
    const text = generateRecord(20_000);
    const parser = new KifuParser();
    const game = new Game();
    for (const ev of parser.feed(text)) game.apply(ev);
    const board = createBoard({ game, ctx: stubCtx(), cssSize: 760, padding: 30, view: 'N' });
    board.render();
    const t0 = performance.now();
    board.setViewOrientation('RR');
    const hit = board.hitTest(380, 380); // 切换后立即可点击
    const dt = performance.now() - t0;
    console.log(`切换 + 命中测试：${dt.toFixed(2)} ms（${game.moveCount} 手在盘）`);
    expect(hit).not.toBeNull();
    expect(dt).toBeLessThan(70);
  });
});
