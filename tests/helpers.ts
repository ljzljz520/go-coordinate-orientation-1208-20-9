import { Game, type ConfirmableInterval } from '../src/core/game';
import type { Color, ParseEvent } from '../src/core/parser';
import { KifuParser } from '../src/core/parser';
import type { OrientationCode, Point } from '../src/core/orientation';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ORIS: OrientationCode[] = ['N', 'R', 'RR', 'RRR', 'FX', 'FY', 'FD', 'FA'];

/** 生成一份带多次朝向切换的大棋谱，用于吞吐与重放对照。 */
export function generateRecord(moveCount: number, size = 19): string {
  const parts: string[] = ['KIFU/1', `SZ[${size}]`, 'OR[N]'];
  for (let i = 0; i < moveCount; i++) {
    if (i > 0 && i % 400 === 0) parts.push(`OR[${ORIS[(i / 400) % 8]}]`);
    const x = (i * 7 + 3) % size;
    const y = (i * 11 + 5) % size;
    const coord = String.fromCharCode(97 + x) + String.fromCharCode(97 + y);
    parts.push(`;${i % 2 === 0 ? 'B' : 'W'}[${coord}]`);
  }
  return parts.join('\n') + '\n';
}

export interface MoveSnap {
  index: number;
  color: Color;
  record: Point | null;
  orientation: OrientationCode;
  real: Point | null;
}

export interface RunResult {
  events: ParseEvent[];
  moves: MoveSnap[];
  intervals: ConfirmableInterval[];
}

export function runChunks(text: string, chunks: string[]): RunResult {
  const parser = new KifuParser();
  const game = new Game();
  const events: ParseEvent[] = [];
  for (const chunk of chunks) {
    for (const ev of parser.feed(chunk)) {
      events.push(ev);
      game.apply(ev);
    }
  }
  parser.end();
  return {
    events,
    moves: game.moves.map((m) => ({
      index: m.index,
      color: m.color,
      record: m.record,
      orientation: m.orientation,
      real: m.real,
    })),
    intervals: game.confirmableIntervals(),
  };
}

export function splitEvery(text: string, n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += n) out.push(text.slice(i, i + n));
  return out;
}

export function splitRandom(text: string, rand: () => number, max = 9): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const n = 1 + Math.floor(rand() * max);
    out.push(text.slice(i, i + n));
    i += n;
  }
  return out;
}

export interface DrivenStream {
  game: Game;
  parser: KifuParser;
  /** 已完整消费（令牌闭合）的字节偏移。 */
  offset: number;
  /** 各封盘事实：生效手号、闭合偏移与封盘那一刻的朝向。 */
  seals: { moveNumber: number; offset: number; orientation: OrientationCode }[];
}

/** 按给定切块驱动记谱流；封盘偏移由封盘令牌闭合瞬间自带，与切块方式无关。 */
export function driveStream(text: string, chunks: string[]): DrivenStream {
  const parser = new KifuParser();
  const game = new Game();
  for (const chunk of chunks) {
    for (const ev of parser.feed(chunk)) game.apply(ev);
  }
  parser.end();
  return {
    game,
    parser,
    offset: parser.bytesConsumed,
    seals: game.seals.map((s) => ({
      moveNumber: s.moveNumber,
      offset: s.offset,
      orientation: s.orientation,
    })),
  };
}
