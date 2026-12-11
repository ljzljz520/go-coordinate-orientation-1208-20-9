import { describe, expect, it } from 'vitest';
import fixtureText from '../src/fixtures/corner-fights.kifu?raw';
import {
  generateRecord,
  mulberry32,
  runChunks,
  splitEvery,
  splitRandom,
} from './helpers';

describe('整段解析与逐字节重放对照', () => {
  it('验收谱：逐字节重放与整段解析完全吻合', () => {
    const whole = runChunks(fixtureText, [fixtureText]);
    const bytewise = runChunks(fixtureText, splitEvery(fixtureText, 1));
    expect(bytewise.events).toEqual(whole.events);
    expect(bytewise.moves).toEqual(whole.moves);
    expect(bytewise.intervals).toEqual(whole.intervals);
  });

  it('验收谱：随机切块重放同样吻合', () => {
    const whole = runChunks(fixtureText, [fixtureText]);
    const rand = mulberry32(20261211);
    for (let trial = 0; trial < 30; trial++) {
      const r = runChunks(fixtureText, splitRandom(fixtureText, rand));
      expect(r.events).toEqual(whole.events);
      expect(r.moves).toEqual(whole.moves);
      expect(r.intervals).toEqual(whole.intervals);
    }
  });

  it('生成谱（多次改向）：逐字节与整段一致', () => {
    const text = generateRecord(5000);
    const whole = runChunks(text, [text]);
    const bytewise = runChunks(text, splitEvery(text, 1));
    expect(bytewise.events).toEqual(whole.events);
    expect(bytewise.moves).toEqual(whole.moves);
    expect(bytewise.intervals).toEqual(whole.intervals);
  });
});
