import type { JobClaim, JobKind, BackgroundJobsService } from '@nexora/database';
import { isPermanentError } from './retry-policy';

export class BackgroundJobRunner {
  private timer?: ReturnType<typeof setInterval>;
  private tick?: Promise<void>;

  constructor(
    private readonly jobs: BackgroundJobsService,
    private readonly kinds: readonly JobKind[],
    private readonly execute: (job: JobClaim) => Promise<unknown>,
    private readonly log: (error: unknown) => void,
    private readonly schedule?: () => Promise<unknown>,
  ) {}

  start() {
    if (process.env.NODE_ENV === 'test' || process.env.JOBS_ENABLED === 'false') return;
    this.timer = setInterval(() => {
      if (this.tick) return;
      this.tick = this.poll()
        .catch(this.log)
        .finally(() => {
          this.tick = undefined;
        });
    }, 2000);
    this.timer.unref();
  }

  async stop() {
    clearInterval(this.timer);
    await this.tick;
  }

  private async poll() {
    await this.schedule?.();
    const job = await this.jobs.claim(this.kinds);
    if (!job) return;
    try {
      await this.execute(job);
    } catch (error) {
      this.log(error);
      await this.jobs.reportFailure(job, isPermanentError(error));
    }
  }
}
