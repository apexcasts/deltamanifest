import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { ChangedComponent, SkippedType } from './deltaScanner.js';
import { DeltaManifestResult } from './result.js';

export type JobState = 'running' | 'completed' | 'failed';

/** Everything the detached worker needs to run the scan without the parent. */
export type JobParams = {
  username: string;
  apiVersion: string;
  hours: number;
  sinceUtc: string;
  /** Absolute path — the worker has a different cwd than the parent. */
  outputFile: string;
  metadata?: string[];
  excludeMetadata?: string[];
  modifiedBy?: string;
  includeManaged: boolean;
  concurrency?: number;
};

export type JobResult = {
  manifestPath: string;
  typeCount: number;
  componentCount: number;
  components: ChangedComponent[];
  skippedTypes: SkippedType[];
};

export type JobStatus = {
  jobId: string;
  state: JobState;
  startedAt: string;
  finishedAt?: string;
  params: JobParams;
  result?: JobResult;
  error?: string;
};

/** Default root for job directories: ~/.deltamanifest/jobs */
export function defaultJobsDir(): string {
  return join(homedir(), '.deltamanifest', 'jobs');
}

export function jobDirFor(jobsRoot: string, jobId: string): string {
  return join(jobsRoot, jobId);
}

export function statusPath(jobDir: string): string {
  return join(jobDir, 'status.json');
}

export async function readStatus(jobDir: string): Promise<JobStatus> {
  const raw = await readFile(statusPath(jobDir), 'utf8');
  return JSON.parse(raw) as JobStatus;
}

/** Write status atomically (tmp + rename) so concurrent readers never see a partial file. */
export async function writeStatus(jobDir: string, status: JobStatus): Promise<void> {
  await mkdir(jobDir, { recursive: true });
  const tmp = join(jobDir, 'status.json.tmp');
  await writeFile(tmp, JSON.stringify(status, null, 2), 'utf8');
  await rename(tmp, statusPath(jobDir));
}

/** Map a persisted job status onto the shared `--json` result shape. */
export function statusToResult(status: JobStatus, jobDir: string): DeltaManifestResult {
  return {
    async: true,
    jobId: status.jobId,
    jobDir,
    state: status.state,
    manifestPath: status.params.outputFile,
    apiVersion: status.params.apiVersion,
    sinceUtc: status.params.sinceUtc,
    hours: status.params.hours,
    typeCount: status.result?.typeCount ?? 0,
    componentCount: status.result?.componentCount ?? 0,
    components: status.result?.components ?? [],
    skippedTypes: status.result?.skippedTypes ?? [],
    ...(status.error ? { error: status.error } : {}),
  };
}
