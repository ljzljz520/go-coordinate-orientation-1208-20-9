// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { KifuParser } from '../src/core/parser';
import {
  applyOrientation,
  invertOrientation,
  ORIENTATIONS,
  type OrientationCode,
} from '../src/core/orientation';
import { createBoard, type Ctx2D, type Hit } from '../src/ui/board';
import { createDial } from '../src/ui/dial';
import { renderScoreSheet } from '../src/ui/scoresheet';
import { realToScreen } from '../src/ui/view';
import fixtureText from '../src/fixtures/corner-fights.kifu?raw';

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

const cut = fixtureText.lastIndexOf('OR!');
const beforeCorrection = fixtureText.slice(0, cut);

function setup(view: OrientationCode = 'N') {
  const game = new Game();
  const parser = new KifuParser();
  for (const ev of parser.feed(beforeCorrection)) game.apply(ev);
  const copies: Hit[] = [];
  const board = createBoard({
    game,
    ctx: stubCtx(),
    cssSize: 760,
    padding: 30,
    view,
    onCopy: (h) => copies.push(h),
  });
  return { game, parser, board, copies };
}

describe('拖动中切视向 + 晚到更正：外观不变，复制按当时谱面语义', () => {
  it('同一屏幕点复制出最新一手自己的谱面坐标，原编号不变', () => {
    const { game, parser, board, copies } = setup('N');
    // 最新一手 #25：谱面 ab，更正前实盘 (18,1)
    expect(game.lastMove!.index).toBe(25);
    expect(game.lastMove!.real).toEqual({ x: 18, y: 1 });
    const sp = realToScreen({ x: 18, y: 1 }, 'N', board.geometry);

    board.pointerDown(sp.x, sp.y);
    board.pointerMove(sp.x + 2, sp.y + 1); // 按住小幅移动，未构成拖拽

    // 更正晚到，先到半截：旧朝向稳住，棋盘不翻
    expect(parser.feed('OR![R')).toEqual([]);
    expect(game.currentOrientation).toBe('FX');
    expect(game.lastMove!.real).toEqual({ x: 18, y: 1 });

    // 拖动中切换视向 N → FY
    board.setViewOrientation('FY');

    // 更正收齐：第二段改判 RR；#25 实盘 (18,17)，在 FY 视向下屏幕位置不变
    for (const ev of parser.feed('R]\n')) game.apply(ev);
    expect(game.currentOrientation).toBe('RR');
    expect(game.lastMove!.real).toEqual({ x: 18, y: 17 });
    expect(realToScreen(game.lastMove!.real!, 'FY', board.geometry)).toEqual(sp);

    const hit = board.pointerUp(sp.x, sp.y);
    expect(hit).not.toBeNull();
    expect(copies).toHaveLength(1);
    expect(copies[0]!.record).toEqual({ x: 0, y: 1 }); // 谱面语义：ab
    expect(copies[0]!.recordToken).toBe('ab');
    expect(copies[0]!.recordLabel).toBe('A18');
    expect(copies[0]!.real).toEqual({ x: 18, y: 17 });
    expect(game.lastMove!.index).toBe(25); // 视图旋转与更正都不改原编号
  });

  it('视图旋转不改变复制结果（按当时谱面语义）', () => {
    const { game, board } = setup();
    const target = game.moves[4]!; // #5，第一段的手
    const expected = applyOrientation(
      invertOrientation(game.currentOrientation),
      target.real!,
      19,
    );
    const seen = new Set<string>();
    for (const code of ORIENTATIONS) {
      board.setViewOrientation(code);
      const sp = realToScreen(target.real!, code, board.geometry);
      const hit = board.hitTest(sp.x, sp.y)!;
      expect(hit.record).toEqual(expected);
      seen.add(`${hit.record.x},${hit.record.y}`);
    }
    expect(seen.size).toBe(1);
  });

  it('真正的拖拽（超过阈值）不触发复制', () => {
    const { board, copies } = setup();
    board.pointerDown(100, 100);
    board.pointerMove(140, 140);
    expect(board.pointerUp(140, 140)).toBeNull();
    expect(copies).toHaveLength(0);
  });
});

describe('人工记谱表：到齐前后两个可确认区间', () => {
  it('更正前区间按 FX 确认，更正后按 RR 确认并标注到齐', () => {
    const container = document.createElement('div');
    const game = new Game();
    const parser = new KifuParser();
    for (const ev of parser.feed(beforeCorrection)) game.apply(ev);
    renderScoreSheet(container, game, null);
    let text = container.textContent!;
    expect(text).toContain('手数 1–13');
    expect(text).toContain('手数 14–25');
    expect(text).toContain('朝向 FX');
    expect(text).not.toContain('更正已到齐');
    expect(text).toContain('#25');

    for (const ev of parser.feed('OR![RR]\n')) game.apply(ev);
    renderScoreSheet(container, game, null);
    text = container.textContent!;
    expect(text).toContain('朝向 RR');
    expect(text).toContain('更正已到齐');
    expect(text).toContain('#25'); // 原编号不变
  });

  it('接收中提示到齐前的确认依据', () => {
    const container = document.createElement('div');
    const game = new Game();
    const parser = new KifuParser();
    for (const ev of parser.feed(beforeCorrection)) game.apply(ev);
    parser.feed('OR![R');
    renderScoreSheet(container, game, parser.pendingText);
    const text = container.textContent!;
    expect(text).toContain('接收中');
    expect(text).toContain('OR![R');
    expect(text).toContain('朝向 FX'); // 旧朝向保持
  });
});

describe('视向转盘', () => {
  it('切换到指定视向并触发回调', () => {
    const seen: OrientationCode[] = [];
    const dial = createDial((c) => seen.push(c));
    document.body.appendChild(dial.element);
    dial.select('FY');
    dial.select('RR');
    expect(seen).toEqual(['FY', 'RR']);
    expect(dial.value).toBe('RR');
    const active = dial.element.querySelector('.active');
    expect(active?.textContent).toContain('RR');
    expect(active?.textContent).not.toContain('RRR');
  });
});
