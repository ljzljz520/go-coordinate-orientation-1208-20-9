import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import {
  PollRoom,
  classifyTickets,
  mergeTally,
  tallyClassified,
  type VoteInput,
  type VoteTicket,
} from '../src/core/poll';
import { applyOrientation, invertOrientation, ORIENTATIONS, type OrientationCode, type Point } from '../src/core/orientation';
import { KifuParser } from '../src/core/parser';
import { driveStream, mulberry32, splitEvery, splitRandom } from './helpers';
import pollKifu from '../src/fixtures/poll-round.kifu?raw';

function ticketOf(room: PollRoom, vote: VoteInput): VoteTicket {
  const t = room.cast(vote);
  if (!t) throw new Error('cast rejected unexpectedly');
  return t;
}

function roomFor(size = 19): PollRoom {
  return new PollRoom({ size });
}

describe('竞猜现场：按观众朝向换算真实交点', () => {
  it('同一实盘交点在不同视向下点选，后台统一到同一真实交点', () => {
    const room = roomFor();
    const real: Point = { x: 3, y: 7 };
    for (const view of ORIENTATIONS) {
      const screen = applyOrientation(view, real, 19);
      const t = ticketOf(room, {
        tableId: `t-${view}`,
        view,
        screen,
        arrivalOffset: 5,
      });
      expect(t.real).toEqual(real);
    }
    room.markSeal(1, 100);
    const result = room.settle('N', real);
    expect(result.uniquePoints).toBe(1);
    expect(result.tally[0]!.count).toBe(8);
    expect(result.hit).toBe(true);
  });

  it('视向逆变换就是点选换算，与棋盘 view.ts 语义一致', () => {
    const room = roomFor();
    const screen: Point = { x: 0, y: 0 };
    const t = ticketOf(room, { tableId: 'a', view: 'RR', screen, arrivalOffset: 1 });
    expect(t.real).toEqual(applyOrientation(invertOrientation('RR'), screen, 19));
    expect(t.real).toEqual({ x: 18, y: 18 });
  });

  it('落在棋盘外的点选拒收', () => {
    const room = roomFor();
    expect(room.cast({ tableId: 'a', view: 'N', screen: { x: -1, y: 0 }, arrivalOffset: 1 })).toBeNull();
    expect(room.cast({ tableId: 'a', view: 'N', screen: { x: 19, y: 0 }, arrivalOffset: 1 })).toBeNull();
    expect(room.ticketCount).toBe(0);
  });
});

describe('封盘判定：有效票、替代票、晚票', () => {
  it('偏移大于封盘闭合偏移的票进晚票册单列，不进正式票册', () => {
    const room = roomFor();
    room.markSeal(1, 100);
    const lateTicket = room.cast({ tableId: 'a', view: 'N', screen: { x: 1, y: 1 }, arrivalOffset: 101 });
    expect(lateTicket).toBeNull();
    expect(room.ticketCount).toBe(0);
    expect(room.lateCount).toBe(1);
    const t = ticketOf(room, { tableId: 'a', view: 'N', screen: { x: 1, y: 1 }, arrivalOffset: 100 });
    expect(t.seq).toBe(1); // 晚票也占用全局票序，正式票册里没有它
    const result = room.settle('N', null);
    expect(result.validCount).toBe(1);
    expect(result.lateCount).toBe(1);
    expect(result.lateTickets[0]!.arrivalOffset).toBe(101);
    expect(result.lateTickets[0]!.state).toBe('late');
  });

  it('同桌多投只认封盘前最后一投，旧票标 superseded', () => {
    const room = roomFor();
    ticketOf(room, { tableId: 'a', view: 'N', screen: { x: 1, y: 1 }, arrivalOffset: 10 });
    ticketOf(room, { tableId: 'a', view: 'N', screen: { x: 2, y: 2 }, arrivalOffset: 20 });
    ticketOf(room, { tableId: 'b', view: 'N', screen: { x: 2, y: 2 }, arrivalOffset: 30 });
    room.markSeal(1, 100);
    const result = room.settle('N', { x: 2, y: 2 });
    expect(result.validCount).toBe(2);
    expect(result.supersededCount).toBe(1);
    expect(result.validTickets.map((t) => t.tableId).sort()).toEqual(['a', 'b']);
    expect(result.tickets.find((t) => t.state === 'superseded')!.real).toEqual({ x: 1, y: 1 });
    expect(result.tally[0]).toMatchObject({ count: 2, point: { x: 2, y: 2 } });
    expect(result.hit).toBe(true);
    expect(result.hitCount).toBe(2);
  });

  it('答案手为停一手（null）时无人判中', () => {
    const room = roomFor();
    ticketOf(room, { tableId: 'a', view: 'N', screen: { x: 1, y: 1 }, arrivalOffset: 1 });
    room.markSeal(1, 100);
    const result = room.settle('N', null);
    expect(result.answer).toBeNull();
    expect(result.hit).toBe(false);
    expect(result.hitCount).toBe(0);
  });

  it('重复封盘抛错', () => {
    const room = roomFor();
    room.markSeal(1, 100);
    expect(() => room.markSeal(2, 200)).toThrow(/already sealed/);
  });

  it('未封盘就汇出抛错', () => {
    const room = roomFor();
    expect(() => room.settle('N', null)).toThrow(/not been sealed/);
  });
});

describe('交点统计：纯函数口径确定且可分片', () => {
  it('计数顺序按票数降序、再按坐标升序，跨实现稳定', () => {
    const room = roomFor();
    const picks: Point[] = [
      { x: 5, y: 5 },
      { x: 1, y: 1 },
      { x: 1, y: 1 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ];
    picks.forEach((p, i) =>
      ticketOf(room, { tableId: `t${i}`, view: 'N', screen: p, arrivalOffset: i }),
    );
    room.markSeal(1, 100);
    const result = room.settle('N', { x: 1, y: 1 });
    expect(result.tally.map((r) => r.point)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 5, y: 5 },
    ]);
    expect(result.tally.map((r) => r.count)).toEqual([3, 2, 1]);
    expect(result.winner!.point).toEqual({ x: 0, y: 0 });
    expect(result.hit).toBe(false); // 众数点与答案不同
  });

  it('封盘判定一次完成后再分片计数，合并结果与单分片完全一致', () => {
    const tickets: VoteTicket[] = Array.from({ length: 40 }, (_, i) => ({
      tableId: `t${i}`,
      view: 'N' as OrientationCode,
      screen: { x: i % 19, y: (i * 3) % 19 },
      arrivalOffset: i * 10,
      seq: i,
      real: { x: i % 19, y: (i * 3) % 19 },
    }));
    const classified = classifyTickets(tickets, 200);
    const whole = tallyClassified(classified);
    const shards: ReturnType<typeof tallyClassified>[] = [];
    for (let s = 0; s < 4; s++) {
      shards.push(tallyClassified(classified.filter((_, i) => i % 4 === s)));
    }
    expect(mergeTally(shards)).toEqual(whole);
  });
});

describe('逐桌续读与整谱读取：有效票、交点、封盘手号完全一致', () => {
  interface PlannedVote extends VoteInput {
    real: Point;
    expectAccepted: boolean;
  }

  /** 固定票册：200 桌各投 1–3 票，混合封盘前、字节边界与封盘后；票与切块方式无关。 */
  function planVotes(sealOffset: number): PlannedVote[] {
    const rand = mulberry32(20261211);
    const votes: PlannedVote[] = [];
    for (let table = 0; table < 200; table++) {
      const tableId = `desk-${table}`;
      const view = ORIENTATIONS[table % ORIENTATIONS.length]!;
      const n = 1 + Math.floor(rand() * 3);
      for (let k = 0; k < n; k++) {
        const real: Point = { x: Math.floor(rand() * 19), y: Math.floor(rand() * 19) };
        const screen = applyOrientation(view, real, 19);
        const arrivalOffset = Math.floor(rand() * (sealOffset + 40)) - 5;
        votes.push({
          tableId,
          view,
          screen,
          arrivalOffset,
          real,
          expectAccepted: arrivalOffset <= sealOffset,
        });
      }
    }
    return votes;
  }

  function simulate(chunks: string[]) {
    const stream = driveStream(pollKifu, chunks);
    expect(stream.seals).toHaveLength(1);
    const seal = stream.seals[0]!;
    const room = new PollRoom({ size: stream.game.size });
    room.markSeal(seal.moveNumber, seal.offset);
    const late: PlannedVote[] = [];
    for (const v of planVotes(seal.offset)) {
      const ticket = room.cast(v);
      if (v.expectAccepted) {
        expect(ticket).not.toBeNull();
        expect(ticket!.real).toEqual(v.real);
      } else {
        expect(ticket).toBeNull();
        late.push(v);
      }
    }
    const answerMove = stream.game.moves[seal.moveNumber - 1]!;
    const result = room.settle(seal.orientation, answerMove.real);
    return { seal, result, game: stream.game, lateCount: late.length };
  }

  it('整谱一次读取的基线', () => {
    const { seal, result, game } = simulate([pollKifu]);
    expect(seal.moveNumber).toBe(15);
    expect(seal.offset).toBe(pollKifu.indexOf('SEAL') + 4);
    expect(seal.orientation).toBe('FX');
    expect(game.moves[14]!.record).toEqual({ x: 3, y: 2 });
    expect(result.sealedMoveNumber).toBe(15);
    // 封盘朝向锁在封盘那一刻（FX），晚到的 RR 更正不改封盘快照
    expect(result.sealOrientation).toBe('FX');
    // 实战答案以揭晓时的最终真实交点为准（RR 更正后）
    expect(result.answer).toEqual(applyOrientation('RR', { x: 3, y: 2 }, 19));
    expect(game.currentOrientation).toBe('RR');
    expect(game.seals[0]!.orientation).toBe('FX');
  });

  it('逐字节续读与整谱读取的封盘事实和成绩逐票吻合', () => {
    const whole = simulate([pollKifu]);
    const bytewise = simulate(splitEvery(pollKifu, 1));
    expect(bytewise.seal).toEqual(whole.seal);
    expect({
      sealedMoveNumber: bytewise.result.sealedMoveNumber,
      sealOffset: bytewise.result.sealOffset,
      sealOrientation: bytewise.result.sealOrientation,
      answer: bytewise.result.answer,
      validCount: bytewise.result.validCount,
      supersededCount: bytewise.result.supersededCount,
      uniquePoints: bytewise.result.uniquePoints,
      tally: bytewise.result.tally,
    }).toEqual({
      sealedMoveNumber: whole.result.sealedMoveNumber,
      sealOffset: whole.result.sealOffset,
      sealOrientation: whole.result.sealOrientation,
      answer: whole.result.answer,
      validCount: whole.result.validCount,
      supersededCount: whole.result.supersededCount,
      uniquePoints: whole.result.uniquePoints,
      tally: whole.result.tally,
    });
    expect(bytewise.result.validTickets).toEqual(whole.result.validTickets);
    expect(bytewise.result.tickets).toEqual(whole.result.tickets);
  });

  it('30 组随机切块同样吻合（含封盘令牌被切在任意字节）', () => {
    const whole = simulate([pollKifu]);
    const rand = mulberry32(90325);
    for (let trial = 0; trial < 30; trial++) {
      const r = simulate(splitRandom(pollKifu, rand, 7));
      expect(r.seal).toEqual(whole.seal);
      expect(r.result.validTickets).toEqual(whole.result.validTickets);
      expect(r.result.tally).toEqual(whole.result.tally);
    }
  });
});

describe('封盘令牌与朝向更正的字节拆分', () => {
  it('SEAL 被拆成四字节逐个送达，闭合前票照收、闭合瞬间封盘', () => {
    const parser = new KifuParser();
    const game = new Game();
    const room = new PollRoom({ size: 19 });
    parser.feed('KIFU/1\nSZ[19]\nOR[N]\n;B[pd]\n;W[dd]\n');
    expect(parser.feed('SE')).toEqual([]);
    expect(parser.feed('A')).toEqual([]);
    expect(room.sealed).toBe(false);
    // 闭合前的票仍然有效
    const before = room.cast({
      tableId: 'z',
      view: 'N',
      screen: { x: 1, y: 1 },
      arrivalOffset: parser.bytesConsumed,
    });
    expect(before).not.toBeNull();
    const events = parser.feed('L\n');
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('seal');
    const sealOffset = (events[0] as { offset: number }).offset;
    expect(sealOffset).toBe(parser.bytesConsumed - 1); // 末尾换行尚未消费
    for (const ev of events) game.apply(ev);
    expect(game.seals[0]!.offset).toBe(sealOffset);
    room.markSeal(game.moveCount + 1, sealOffset);
    expect(room.sealed).toBe(true);
    expect(room.cast({ tableId: 'z', view: 'N', screen: { x: 2, y: 2 }, arrivalOffset: sealOffset + 1 })).toBeNull();
    expect(room.ticketCount).toBe(1);
  });

  it('封盘后的朝向更正不影响已封手号与封盘朝向', () => {
    const stream = driveStream(pollKifu, [pollKifu]);
    const seal = stream.game.seals[0]!;
    const room = new PollRoom({ size: 19 });
    room.markSeal(seal.moveNumber, seal.offset!);
    const answer = stream.game.moves[seal.moveNumber - 1]!;
    const result = room.settle(seal.orientation, answer.real);
    expect(result.sealOrientation).toBe('FX');
    expect(seal.orientation).toBe('FX');
    // 更正后该手自身的朝向被回改，但封盘快照不动
    expect(answer.orientation).toBe('RR');
    expect(result.sealedMoveNumber).toBe(seal.moveNumber);
  });
});
