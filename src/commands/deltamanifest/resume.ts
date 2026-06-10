import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Flags, SfCommand } from '@salesforce/sf-plugins-core';
import { Duration } from '@salesforce/kit';
import { Messages } from '@salesforce/core';
import { DeltaManifestResult } from '../../core/result.js';
import {
  JobStatus,
  defaultJobsDir,
  jobDirFor,
  readStatus,
  statusPath,
  statusToResult,
} from '../../core/jobStore.js';

Messages.importMessagesDirectory(dirname(fileURLToPath(import.meta.url)));
const messages = Messages.loadMessages('deltamanifest', 'deltamanifest.resume');

const POLL_INTERVAL_MS = 2000;

export default class Resume extends SfCommand<DeltaManifestResult> {
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    'job-id': Flags.string({
      char: 'i',
      required: true,
      summary: messages.getMessage('flags.job-id.summary'),
    }),
    'job-dir': Flags.string({
      summary: messages.getMessage('flags.job-dir.summary'),
    }),
    wait: Flags.duration({
      unit: 'minutes',
      summary: messages.getMessage('flags.wait.summary'),
    }),
  };

  public async run(): Promise<DeltaManifestResult> {
    const { flags } = await this.parse(Resume);
    const jobsRoot = flags['job-dir'] ?? defaultJobsDir();
    const jobDir = jobDirFor(jobsRoot, flags['job-id']);

    let status = await this.loadStatus(jobDir, flags['job-id']);

    if (status.state === 'running' && flags.wait) {
      status = await this.pollUntilDone(jobDir, flags.wait);
    }

    const result = statusToResult(status, jobDir);
    this.report(result, jobDir);
    return result;
  }

  private async loadStatus(jobDir: string, jobId: string): Promise<JobStatus> {
    try {
      return await readStatus(jobDir);
    } catch {
      this.error(messages.getMessage('error.not-found', [jobId, statusPath(jobDir)]));
    }
  }

  private async pollUntilDone(jobDir: string, wait: Duration): Promise<JobStatus> {
    const deadline = Date.now() + wait.milliseconds;
    this.spinner.start(messages.getMessage('spinner.waiting'));

    let status = await readStatus(jobDir);
    while (status.state === 'running' && Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS);
      status = await readStatus(jobDir);
    }

    this.spinner.stop();
    return status;
  }

  private report(result: DeltaManifestResult, jobDir: string): void {
    switch (result.state) {
      case 'completed':
        this.log(
          messages.getMessage('completed', [
            result.componentCount,
            result.typeCount,
            result.manifestPath,
          ])
        );
        this.log('');
        this.log(messages.getMessage('retrieve-hint', [result.manifestPath]));
        if (result.skippedTypes.length > 0) {
          this.warn(messages.getMessage('warning.skipped', [result.skippedTypes.length]));
          for (const s of result.skippedTypes) this.warn(`  ${s.type}: ${s.reason}`);
        }
        break;
      case 'failed':
        this.error(messages.getMessage('failed', [result.error ?? 'unknown error']));
        break;
      default:
        this.warn(messages.getMessage('still-running', [result.jobId ?? '', jobDir]));
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}
