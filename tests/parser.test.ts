import { describe, expect, it } from 'vitest';
import { KifuParseError, KifuParser } from '../src/core/parser';

describe('流式解析器', () => {
  it('完整令牌序列一次解析', () => {
    const p = new KifuParser();
    const ev = p.feed('KIFU/1\nSZ[19]\nOR[N]\n;B[pd]\n;W[]\nC[hi]\nOR![RR]\n;W[qa]');
    p.end();
    expect(ev.map((e) => e.type)).toEqual([
      'header',
      'size',
      'orientation',
      'move',
      'move',
      'comment',
      'orientation',
      'move',
    ]);
    expect(ev[3]).toEqual({ type: 'move', color: 'B', coord: { x: 15, y: 3 } });
    expect(ev[4]).toEqual({ type: 'move', color: 'W', coord: null });
    expect(ev[6]).toEqual({ type: 'orientation', code: 'RR', correction: true });
  });

  it('朝向声明未收齐时不发出任何事件', () => {
    const p = new KifuParser();
    p.feed('KIFU/1\nOR[N]\n;B[cc]\n');
    expect(p.feed('OR[F')).toEqual([]);
    expect(p.pending).toBe(true);
    expect(p.pendingText).toBe('OR[F');
    const ev = p.feed('X]\n;B[dd]');
    expect(ev.map((e) => e.type)).toEqual(['orientation', 'move']);
    expect(ev[0]).toEqual({ type: 'orientation', code: 'FX', correction: false });
    expect(p.pending).toBe(false);
  });

  it('朝向更正拆成两半，到齐前旧声明稳住', () => {
    const p = new KifuParser();
    p.feed('KIFU/1\nOR[FX]\n;B[cc]\n');
    expect(p.feed('OR![R')).toEqual([]);
    expect(p.pending).toBe(true);
    const ev = p.feed('R]\n;W[dd]');
    expect(ev[0]).toEqual({ type: 'orientation', code: 'RR', correction: true });
    expect(ev[1]).toEqual({ type: 'move', color: 'W', coord: { x: 3, y: 3 } });
  });

  it('落子令牌可任意拆分', () => {
    const p = new KifuParser();
    p.feed('KIFU/1\n');
    expect(p.feed(';B[p')).toEqual([]);
    const ev = p.feed('d]');
    expect(ev[0]).toEqual({ type: 'move', color: 'B', coord: { x: 15, y: 3 } });
  });

  it('文件头可拆分，错位文件头报错', () => {
    const p = new KifuParser();
    expect(p.feed('KIF')).toEqual([]);
    expect(p.feed('U/1\nSZ[19]')).toHaveLength(2);
    const bad = new KifuParser();
    expect(() => bad.feed('KIFU/2')).toThrow(KifuParseError);
  });

  it('注释可拆分', () => {
    const p = new KifuParser();
    p.feed('KIFU/1\n');
    expect(p.feed('C[前半')).toEqual([]);
    expect(p.feed('后半]')[0]).toEqual({ type: 'comment', text: '前半后半' });
  });

  it('非法输入抛错并带偏移', () => {
    const p1 = new KifuParser();
    expect(() => p1.feed('KIFU/1\nOR[ZZ]')).toThrow(KifuParseError);
    const p2 = new KifuParser();
    expect(() => p2.feed('KIFU/1\n;B[p1]')).toThrow(/offset/);
    const p3 = new KifuParser();
    expect(() => p3.feed('KIFU/1\n;X[aa]')).toThrow(KifuParseError);
    const p4 = new KifuParser();
    expect(() => p4.feed('KIFU/1\n;B[abc]')).toThrow(KifuParseError);
  });

  it('流结束时仍有半截令牌则报错', () => {
    const p = new KifuParser();
    p.feed('KIFU/1\nOR[F');
    expect(() => p.end()).toThrow(KifuParseError);
  });

  it('空坐标为停一手', () => {
    const p = new KifuParser();
    const ev = p.feed('KIFU/1\n;W[]');
    expect(ev[1]).toEqual({ type: 'move', color: 'W', coord: null });
  });

  it('封盘令牌带闭合字节偏移，且可逐字节拆分', () => {
    const p = new KifuParser();
    p.feed('KIFU/1\nSZ[19]\n;B[pd]\n');
    expect(p.feed('S')).toEqual([]);
    expect(p.feed('EA')).toEqual([]);
    const ev = p.feed('L\n;W[dd]');
    expect(ev[0]!.type).toBe('seal');
    expect((ev[0] as { offset: number }).offset).toBe('KIFU/1\nSZ[19]\n;B[pd]\nSEAL'.length);
    expect(ev[1]).toMatchObject({ type: 'move', color: 'W' });
  });

  it('封盘偏移是流绝对位置，与切块方式无关（含 64K 缓冲压缩）', () => {
    const head = `KIFU/1\nSZ[19]\n${'C[x]\n'.repeat(20000)}SEAL\n`;
    const whole = new KifuParser();
    let wholeOffset = -1;
    for (const ev of whole.feed(head)) if (ev.type === 'seal') wholeOffset = ev.offset;
    whole.end();

    const chunked = new KifuParser();
    let chunkedOffset = -1;
    for (let i = 0; i < head.length; i += 4096) {
      for (const ev of chunked.feed(head.slice(i, i + 4096))) {
        if (ev.type === 'seal') chunkedOffset = ev.offset;
      }
    }
    chunked.end();
    expect(chunkedOffset).toBe(wholeOffset);
    expect(wholeOffset).toBe(head.indexOf('SEAL') + 4);
  });
});
