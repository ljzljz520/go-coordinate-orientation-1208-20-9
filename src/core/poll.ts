import {
  applyOrientation,
  invertOrientation,
} from './orientation.ts';
import type { OrientationCode, Point } from './orientation.ts';

export type { OrientationCode, Point };

export type TicketState = 'valid' | 'superseded' | 'late';

/** 观众在自己朝向的棋盘上点出的原始一投。 */
export interface VoteInput {
  tableId: string;
  view: OrientationCode;
  /** 观众屏幕朝向里的交点（格坐标），经其视向逆变换得到实盘交点。 */
  screen: Point;
  /** 投出时记谱流已确认消费到的字节偏移；与封盘令牌闭合偏移比早晚。 */
  arrivalOffset: number;
}

export interface VoteTicket extends VoteInput {
  /** 全局顺序号，同一桌的新旧票靠它区分。 */
  seq: number;
  /** 后台统一换算出的真实交点。 */
  real: Point;
}

export interface ClassifiedTicket extends VoteTicket {
  state: TicketState;
}

export interface PollTally {
  point: Point;
  count: number;
  /** 投中该交点的有效桌，按全局票序（seq）排列。 */
  tables: string[];
  /** 与 tables 对齐的全局票序号，供多分片合并时恢复全局顺序。 */
  seqs: number[];
}

export interface PollResult {
  sealedMoveNumber: number;
  /** 封盘令牌最后一个字节落定后的流偏移。 */
  sealOffset: number;
  sealOrientation: OrientationCode;
  answer: Point | null;
  validCount: number;
  supersededCount: number;
  lateCount: number;
  uniquePoints: number;
  tally: PollTally[];
  winner: PollTally | null;
  hitCount: number;
  hit: boolean;
  tickets: ClassifiedTicket[];
  lateTickets: ClassifiedTicket[];
  validTickets: ClassifiedTicket[];
}

export type PointResolver = (screen: Point, view: OrientationCode) => Point | null;

function pointKey(p: Point): string {
  return `${p.x},${p.y}`;
}

/** 封盘判定：偏移大于封盘闭合偏移的是晚票；同桌多投只留封盘前最后一投。 */
export function classifyTickets(
  tickets: readonly VoteTicket[],
  sealOffset: number,
): ClassifiedTicket[] {
  const latestOnTime = new Map<string, number>();
  for (const t of tickets) {
    if (t.arrivalOffset <= sealOffset) {
      const prev = latestOnTime.get(t.tableId);
      if (prev === undefined || t.seq > prev) latestOnTime.set(t.tableId, t.seq);
    }
  }
  return tickets.map((t) => {
    if (t.arrivalOffset > sealOffset) return { ...t, state: 'late' as const };
    if (latestOnTime.get(t.tableId) !== t.seq) return { ...t, state: 'superseded' as const };
    return { ...t, state: 'valid' as const };
  });
}

/** 对已分类的票按真实交点计数，输出顺序确定（票数降序，再按 x、y 升序）。 */
export function tallyClassified(tickets: readonly ClassifiedTicket[]): PollTally[] {
  const map = new Map<string, PollTally>();
  for (const t of tickets) {
    if (t.state !== 'valid') continue;
    const key = pointKey(t.real);
    let row = map.get(key);
    if (!row) {
      row = { point: { x: t.real.x, y: t.real.y }, count: 0, tables: [], seqs: [] };
      map.set(key, row);
    }
    row.count++;
    row.tables.push(t.tableId);
    row.seqs.push(t.seq);
  }
  return [...map.values()].sort(
    (a, b) => b.count - a.count || a.point.x - b.point.x || a.point.y - b.point.y,
  );
}

/** 合并多个分片的统计，并把每个交点的桌名单按全局票序恢复，保证跨实现口径一致。 */
export function mergeTally(shards: readonly (readonly PollTally[])[]): PollTally[] {
  const map = new Map<string, PollTally>();
  for (const shard of shards) {
    for (const row of shard) {
      const key = pointKey(row.point);
      let acc = map.get(key);
      if (!acc) {
        acc = { point: { ...row.point }, count: 0, tables: [], seqs: [] };
        map.set(key, acc);
      }
      acc.count += row.count;
      acc.tables.push(...row.tables);
      acc.seqs.push(...row.seqs);
    }
  }
  for (const acc of map.values()) {
    const order = acc.seqs.map((seq, i) => ({ seq, i })).sort((a, b) => a.seq - b.seq);
    acc.tables = order.map((o) => acc.tables[o.i]!);
    acc.seqs.sort((a, b) => a - b);
  }
  return [...map.values()].sort(
    (a, b) => b.count - a.count || a.point.x - b.point.x || a.point.y - b.point.y,
  );
}

export interface BuildPollInput {
  sealedMoveNumber: number;
  sealOffset: number;
  sealOrientation: OrientationCode;
  answer: Point | null;
  tickets: readonly VoteTicket[];
  /** 已分片统计好的结果；不传则在本线程内单分片统计。 */
  tally?: readonly PollTally[];
}

/** 纯函数：给定全部票与封盘事实，汇出本手成绩。逐桌续读与整谱读取复用同一实现。 */
export function buildPollResult(input: BuildPollInput): PollResult {
  const tickets = classifyTickets(input.tickets, input.sealOffset);
  const tally = input.tally ? [...input.tally] : tallyClassified(tickets);
  const validTickets = tickets.filter((t) => t.state === 'valid');
  const lateTickets = tickets.filter((t) => t.state === 'late');
  const supersededCount = tickets.length - validTickets.length - lateTickets.length;
  const winner = tally[0] ?? null;
  const answerRow = input.answer
    ? tally.find((r) => r.point.x === input.answer!.x && r.point.y === input.answer!.y) ?? null
    : null;
  return {
    sealedMoveNumber: input.sealedMoveNumber,
    sealOffset: input.sealOffset,
    sealOrientation: input.sealOrientation,
    answer: input.answer,
    validCount: validTickets.length,
    supersededCount,
    lateCount: lateTickets.length,
    uniquePoints: tally.length,
    tally,
    winner,
    hitCount: answerRow?.count ?? 0,
    hit: answerRow !== null && winner !== null && answerRow.point === winner.point,
    tickets,
    lateTickets,
    validTickets,
  };
}

export interface PollRoomOptions {
  size: number;
  resolve?: PointResolver;
}

/**
 * 竞猜现场：逐桌投票随记谱流推进写入，封盘令牌到齐即冻结，
 * 下一手落子揭晓后按真实交点统一判中。
 */
export class PollRoom {
  readonly size: number;
  private readonly resolve: PointResolver;
  private readonly tickets: VoteTicket[] = [];
  /** 封盘后才到的晚票：不进正式票册，另行单列。 */
  private readonly late: VoteTicket[] = [];
  private seq = 0;
  private _sealedMoveNumber: number | null = null;
  private _sealOffset: number | null = null;

  constructor(opts: PollRoomOptions) {
    this.size = opts.size;
    const size = opts.size;
    this.resolve =
      opts.resolve ?? ((screen, view) => applyOrientation(invertOrientation(view), screen, size));
  }

  get sealed(): boolean {
    return this._sealOffset !== null;
  }

  get sealedMoveNumber(): number | null {
    return this._sealedMoveNumber;
  }

  get sealOffset(): number | null {
    return this._sealOffset;
  }

  get ticketCount(): number {
    return this.tickets.length;
  }

  get lateCount(): number {
    return this.late.length;
  }

  /**
   * 投出一票。棋盘外的点选拒收；封盘闭合偏移之后到达的票不进正式票册，
   * 另行收进晚票册并返回 null，由后台单列展示。
   */
  cast(vote: VoteInput): VoteTicket | null {
    const real = this.resolve(vote.screen, vote.view);
    if (!real || real.x < 0 || real.y < 0 || real.x >= this.size || real.y >= this.size) {
      return null;
    }
    const ticket: VoteTicket = { ...vote, seq: this.seq++, real: { ...real } };
    if (this._sealOffset !== null && vote.arrivalOffset > this._sealOffset) {
      this.late.push(ticket);
      return null;
    }
    this.tickets.push(ticket);
    return ticket;
  }

  /** 封盘令牌闭合字节到达时调用，记录生效手号与流偏移；只允许封一次。 */
  markSeal(sealedMoveNumber: number, sealOffset: number): void {
    if (this._sealOffset !== null) {
      throw new Error(`poll already sealed at offset ${this._sealOffset}`);
    }
    this._sealedMoveNumber = sealedMoveNumber;
    this._sealOffset = sealOffset;
  }

  settle(sealOrientation: OrientationCode, answer: Point | null): PollResult {
    if (this._sealOffset === null || this._sealedMoveNumber === null) {
      throw new Error('poll has not been sealed');
    }
    const result = buildPollResult({
      sealedMoveNumber: this._sealedMoveNumber,
      sealOffset: this._sealOffset,
      sealOrientation,
      answer,
      tickets: this.tickets,
    });
    return {
      ...result,
      lateCount: this.late.length,
      lateTickets: this.late.map((t) => ({ ...t, state: 'late' as const })),
    };
  }

  /** 已收票的只读快照（四核分片用，不含晚票）。 */
  snapshot(): readonly VoteTicket[] {
    return this.tickets;
  }

  /** 晚票只读快照，供后台单列。 */
  lateSnapshot(): readonly VoteTicket[] {
    return this.late;
  }
}
