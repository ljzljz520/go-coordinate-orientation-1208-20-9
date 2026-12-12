import { describe, expect, it } from 'vitest';
import { PollExporter } from '../src/core/poll-export';
import { PollRoom, type VoteInput, type VoteTicket } from '../src/core/poll';
import { applyOrientation, type Point } from '../src/core/orientation';
import { driveStream } from './helpers';
import pollKifu from '../src/fixtures/poll-round.kifu?raw';

const CORNERS: Point[] = [
  { x: 0, y: 0 },
  { x: 18, y: 18 },
];

/** 千人同时猜两处角点：500 桌压左上、500 桌压右下，各桌视向轮转，另夹旧票与晚票。 */
function buildLoad(sealMoveNumber: number, sealOffset: number, size: number) {
  const room = new PollRoom({ size });
  room.markSeal(sealMoveNumber, sealOffset);
  const expected: VoteTicket[] = [];
  const lateVotes: VoteInput[] = [];
  const ORI = ['N', 'R', 'RR', 'RRR', 'FX', 'FY', 'FD', 'FA'] as const;
  const rand = (i: number, salt: number) => {
    const x = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };

  for (let i = 0; i < 1000; i++) {
    const tableId = `desk-${i}`;
    const view = ORI[i % ORI.length]!;
    const real = CORNERS[i % 2]!;
    const screen = applyOrientation(view, real, size);

    // 部分桌先投过另一处角点，随后改投最终角点：旧票必须是 superseded。
    if (rand(i, 1) < 0.2) {
      const staleReal = CORNERS[(i + 1) % 2]!;
      room.cast({
        tableId,
        view,
        screen: applyOrientation(view, staleReal, size),
        arrivalOffset: 10 + Math.floor(rand(i, 2) * 20),
      });
    }
    const arrivalOffset = 50 + Math.floor(rand(i, 3) * (sealOffset - 50));
    const ticket = room.cast({ tableId, view, screen, arrivalOffset });
    if (ticket) expected.push(ticket);

    // 约 5% 的桌封盘后又补投，必须被拒；晚票另行单列在 lateVotes 里。
    if (rand(i, 4) < 0.05) {
      const late: VoteInput = {
        tableId: `desk-late-${i}`,
        view,
        screen,
        arrivalOffset: sealOffset + 1 + Math.floor(rand(i, 5) * 100),
      };
      expect(room.cast(late)).toBeNull();
      lateVotes.push(late);
    }
  }
  return { room, expected, lateVotes };
}

describe('压测：千人同时猜两处角点', () => {
  it('封盘前有效票逐票吻合，晚票单列', async () => {
    const stream = driveStream(pollKifu, [pollKifu]);
    const seal = stream.seals[0]!;
    const { room, expected, lateVotes } = buildLoad(seal.moveNumber, seal.offset, stream.game.size);
    const answer = stream.game.moves[seal.moveNumber - 1]!;

    const result = room.settle(seal.orientation, answer.real);
    const staleCount = result.supersededCount;
    expect(expected).toHaveLength(1000);
    expect(result.validCount).toBe(1000);
    expect(
      result.validTickets.map((t) => ({
        tableId: t.tableId,
        view: t.view,
        screen: t.screen,
        arrivalOffset: t.arrivalOffset,
        seq: t.seq,
        real: t.real,
      })),
    ).toEqual(expected);
    expect(result.validTickets.every((t) => t.state === 'valid')).toBe(true);
    expect(result.tickets).toHaveLength(1000 + staleCount);
    expect(staleCount).toBeGreaterThan(0);
    // 晚票在入口分流，不进正式票册，由后台另行单列
    expect(result.lateCount).toBe(lateVotes.length);
    expect(result.lateCount).toBeGreaterThan(0);
    expect(result.lateTickets.every((t) => t.arrivalOffset > seal.offset)).toBe(true);
    expect(lateVotes.every((v) => v.arrivalOffset > seal.offset)).toBe(true);

    // 两处角点各 500 票，顺序按坐标升序决胜
    expect(result.uniquePoints).toBe(2);
    const counts = Object.fromEntries(result.tally.map((r) => [`${r.point.x},${r.point.y}`, r.count]));
    expect(counts['0,0']).toBe(500);
    expect(counts['18,18']).toBe(500);
    expect(result.tally[0]!.point).toEqual({ x: 0, y: 0 });
    for (const t of result.validTickets) {
      expect(CORNERS.some((c) => c.x === t.real.x && c.y === t.real.y)).toBe(true);
    }
  });

  it('四核并行汇出本手成绩 ≤ 250 ms（常驻 worker，预热不计）', async () => {
    const stream = driveStream(pollKifu, [pollKifu]);
    const seal = stream.seals[0]!;
    const { room } = buildLoad(seal.moveNumber, seal.offset, stream.game.size);
    const answer = stream.game.moves[seal.moveNumber - 1]!;

    const exporter = new PollExporter(4);
    await exporter.warmup();

    const request = {
      sealedMoveNumber: seal.moveNumber,
      sealOffset: seal.offset,
      sealOrientation: seal.orientation,
      answer: answer.real,
      tickets: room.snapshot(),
    };
    const t0 = performance.now();
    const parallel = await exporter.export(request);
    const dt = performance.now() - t0;
    const inline = exporter.exportInline(request);
    await exporter.terminate();

    console.log(
      `四核汇出：${dt.toFixed(1)} ms（${parallel.validCount} 张有效票 / ${parallel.uniquePoints} 个交点 / 预算 250 ms）`,
    );
    expect(dt).toBeLessThan(250);
    const canon = (rows: typeof parallel.tally) =>
      rows.map((r) => ({ point: r.point, count: r.count, seqs: [...r.seqs].sort((a, b) => a - b) }));
    expect(canon(parallel.tally)).toEqual(canon(inline.tally));
    expect(parallel.tally.map((r) => r.tables)).toEqual(inline.tally.map((r) => r.tables));
    expect(parallel.validCount).toBe(inline.validCount);
    expect(parallel.supersededCount).toBe(inline.supersededCount);
    expect(parallel.answer).toEqual(answer.real);
  });
});
