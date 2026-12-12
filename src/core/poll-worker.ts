import { parentPort } from 'node:worker_threads';
import { tallyClassified, type ClassifiedTicket, type PollTally } from './poll.ts';

export interface TallyJob {
  jobId: number;
  /** 已在主线程完成封盘判定的分片，worker 只做交点计数。 */
  tickets: readonly ClassifiedTicket[];
}

export interface TallyJobResult {
  jobId: number;
  tally: PollTally[];
}

if (parentPort) {
  parentPort.on('message', (job: TallyJob) => {
    parentPort!.postMessage({ jobId: job.jobId, tally: tallyClassified(job.tickets) } satisfies TallyJobResult);
  });
}
