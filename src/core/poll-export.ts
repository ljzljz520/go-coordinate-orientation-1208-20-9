import { Worker } from 'node:worker_threads';
import {
  buildPollResult,
  classifyTickets,
  mergeTally,
  tallyClassified,
  type ClassifiedTicket,
  type OrientationCode,
  type Point,
  type PollResult,
  type PollTally,
  type VoteTicket,
} from './poll.ts';
import type { TallyJob, TallyJobResult } from './poll-worker.ts';

export interface ExportRequest {
  sealedMoveNumber: number;
  sealOffset: number;
  sealOrientation: OrientationCode;
  answer: Point | null;
  tickets: readonly VoteTicket[];
}

export type WorkerFactory = () => Worker;

const defaultFactory: WorkerFactory = () =>
  new Worker(new URL('./poll-worker.ts', import.meta.url));

/**
 * 四核并行汇出：封盘判定（有效 / 替代 / 晚票）在主线程对完整票册做一次，
 * 之后常驻 4 个 worker 各领一片已分类票，并行做交点计数，主线程合并出成绩。
 */
export class PollExporter {
  readonly workerCount: number;
  private readonly workers: Worker[];
  private readonly factory: WorkerFactory;
  private warmed = false;

  constructor(workerCount = 4, factory: WorkerFactory = defaultFactory) {
    this.workerCount = workerCount;
    this.factory = factory;
    this.workers = [];
    for (let i = 0; i < workerCount; i++) this.workers.push(this.factory());
  }

  /** 预热不计入汇出耗时：让 worker 完成模块装载与首轮事件循环。 */
  async warmup(): Promise<void> {
    if (this.warmed) return;
    await Promise.all(
      this.workers.map(
        (w, i) =>
          new Promise<void>((resolve, reject) => {
            const job: TallyJob = { jobId: -1 - i, tickets: [] };
            const onMsg = (r: TallyJobResult) => {
              if (r.jobId === job.jobId) {
                w.off('error', reject);
                resolve();
              }
            };
            w.once('error', reject);
            w.on('message', onMsg);
            w.postMessage(job);
          }),
      ),
    );
    this.warmed = true;
  }

  async terminate(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.terminate()));
  }

  async export(request: ExportRequest): Promise<PollResult> {
    await this.warmup();
    const classified = classifyTickets(request.tickets, request.sealOffset);
    const shards = shardClassified(classified, this.workerCount);
    const shardTallies = await Promise.all(
      this.workers.map(
        (w, i) =>
          new Promise<PollTally[]>((resolve, reject) => {
            const job: TallyJob = { jobId: i, tickets: shards[i]! };
            const onMsg = (r: TallyJobResult) => {
              if (r.jobId === job.jobId) {
                w.off('error', reject);
                resolve(r.tally);
              }
            };
            w.once('error', reject);
            w.on('message', onMsg);
            w.postMessage(job);
          }),
      ),
    );
    return buildPollResult({ ...request, tally: mergeTally(shardTallies) });
  }

  /** 无 worker 环境（浏览器主线程 / 单线程回退）用的同口径同步汇出。 */
  exportInline(request: ExportRequest): PollResult {
    const classified = classifyTickets(request.tickets, request.sealOffset);
    return buildPollResult({ ...request, tally: tallyClassified(classified) });
  }
}

/** 轮转切片：同一桌的新旧票会分散到不同 worker，分片间负载均衡。 */
export function shardClassified(
  tickets: readonly ClassifiedTicket[],
  workerCount: number,
): ClassifiedTicket[][] {
  const shards: ClassifiedTicket[][] = Array.from({ length: workerCount }, () => []);
  tickets.forEach((t, i) => shards[i % workerCount]!.push(t));
  return shards;
}
