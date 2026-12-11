import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { KifuParser } from '../src/core/parser';
import fixtureText from '../src/fixtures/corner-fights.kifu?raw';

const cut = fixtureText.lastIndexOf('OR!');
const beforeCorrection = fixtureText.slice(0, cut);
const correction = fixtureText.slice(cut);

function play(text: string, game = new Game(), parser = new KifuParser()) {
  for (const ev of parser.feed(text)) game.apply(ev);
  return { game, parser };
}

describe('验收谱语义：中途改向 + 两处角部对杀 + 晚到更正', () => {
  it('更正到齐前：第一处对杀在左上角，第二处在右上角', () => {
    const { game } = play(beforeCorrection);
    expect(game.moveCount).toBe(25);
    expect(game.currentOrientation).toBe('FX');
    const fight1 = game.moves.slice(0, 12);
    for (const m of fight1) {
      expect(m.real!.x).toBeLessThanOrEqual(3);
      expect(m.real!.y).toBeLessThanOrEqual(3);
    }
    expect(game.moves[0]!.real).toEqual({ x: 2, y: 2 });
    expect(game.moves[12]!.real).toEqual({ x: 9, y: 9 }); // 天元
    const fight2 = game.moves.slice(13);
    for (const m of fight2) {
      expect(m.real!.x).toBeGreaterThanOrEqual(15);
      expect(m.real!.y).toBeLessThanOrEqual(3);
    }
    expect(game.confirmableIntervals()).toEqual([
      { from: 1, to: 13, code: 'N', corrected: false },
      { from: 14, to: 25, code: 'FX', corrected: false },
    ]);
  });

  it('更正到齐后：第二处对杀整体改落右下角，第一处不动', () => {
    const { game, parser } = play(beforeCorrection);
    play(correction, game, parser);
    parser.end();
    expect(game.currentOrientation).toBe('RR');
    const fight1 = game.moves.slice(0, 13);
    for (const m of fight1) {
      expect(m.real!.x).toBeLessThanOrEqual(9);
      expect(m.real!.y).toBeLessThanOrEqual(9);
    }
    const fight2 = game.moves.slice(13);
    for (const m of fight2) {
      expect(m.real!.x).toBeGreaterThanOrEqual(15);
      expect(m.real!.y).toBeGreaterThanOrEqual(15);
    }
    expect(game.moves[24]!.real).toEqual({ x: 18, y: 17 });
    expect(game.confirmableIntervals()).toEqual([
      { from: 1, to: 13, code: 'N', corrected: false },
      { from: 14, to: 25, code: 'RR', corrected: true },
    ]);
  });

  it('更正声明未收齐时旧朝向稳住，收齐瞬间整体改判', () => {
    const { game, parser } = play(beforeCorrection);
    expect(game.moves[24]!.real).toEqual({ x: 18, y: 1 });
    expect(parser.feed('OR![R')).toEqual([]);
    expect(game.currentOrientation).toBe('FX');
    expect(game.moves[24]!.real).toEqual({ x: 18, y: 1 });
    for (const ev of parser.feed('R]\n')) game.apply(ev);
    expect(game.currentOrientation).toBe('RR');
    expect(game.moves[24]!.real).toEqual({ x: 18, y: 17 });
    expect(game.moves[24]!.index).toBe(25);
  });

  it('原编号与谱面坐标不随更正改变', () => {
    const { game, parser } = play(fixtureText);
    parser.end();
    expect(game.moves.map((m) => m.index)).toEqual(
      Array.from({ length: 25 }, (_, i) => i + 1),
    );
    expect(game.moves[24]!.record).toEqual({ x: 0, y: 1 });
    expect(game.moves[24]!.orientation).toBe('RR');
    expect(game.moves[0]!.record).toEqual({ x: 2, y: 2 });
  });
});
