import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Flags, SfCommand } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { scanForChanges } from '../../core/deltaScanner.js';
import { buildPackageXml } from '../../core/packageXml.js';
import { DeltaManifestResult } from '../../core/result.js';
import {
  JobStatus,
  defaultJobsDir,
  jobDirFor,
  statusToResult,
  writeStatus,
} from '../../core/jobStore.js';

Messages.importMessagesDirectory(dirname(fileURLToPath(import.meta.url)));
const messages = Messages.loadMessages('deltamanifest', 'deltamanifest.generate');

export type { DeltaManifestResult } from '../../core/result.js';

export default class Generate extends SfCommand<DeltaManifestResult> {
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    'target-org': Flags.requiredOrg(),
    'api-version': Flags.orgApiVersion(),
    hours: Flags.integer({
      char: 't',
      summary: messages.getMessage('flags.hours.summary'),
      default: 24,
      min: 1,
    }),
    'output-file': Flags.string({
      char: 'f',
      summary: messages.getMessage('flags.output-file.summary'),
      default: 'manifest/package.xml',
    }),
    metadata: Flags.string({
      char: 'm',
      summary: messages.getMessage('flags.metadata.summary'),
      multiple: true,
    }),
    'exclude-metadata': Flags.string({
      char: 'x',
      summary: messages.getMessage('flags.exclude-metadata.summary'),
      multiple: true,
    }),
    'modified-by': Flags.string({
      summary: messages.getMessage('flags.modified-by.summary'),
    }),
    'include-managed': Flags.boolean({
      summary: messages.getMessage('flags.include-managed.summary'),
      default: false,
    }),
    concurrency: Flags.integer({
      char: 'c',
      summary: messages.getMessage('flags.concurrency.summary'),
      default: 5,
      min: 1,
      max: 15,
    }),
    async: Flags.boolean({
      summary: messages.getMessage('flags.async.summary'),
      default: false,
    }),
    'job-dir': Flags.string({
      summary: messages.getMessage('flags.job-dir.summary'),
    }),
  };

  public async run(): Promise<DeltaManifestResult> {
    const { flags } = await this.parse(Generate);
    const conn = flags['target-org'].getConnection(flags['api-version']);
    const apiVersion = conn.getApiVersion();
    const username = conn.getUsername() ?? flags['target-org'].getUsername();
    if (!username) {
      this.error(messages.getMessage('error.no-username'));
    }

    const since = new Date(Date.now() - flags.hours * 60 * 60 * 1000);
    // Resolve to absolute now: a detached worker runs with a different cwd.
    const outputFile = resolve(flags['output-file']);

    if (flags.async) {
      return this.dispatchAsync({
        username,
        apiVersion,
        sinceUtc: since.toISOString(),
        hours: flags.hours,
        outputFile,
        metadata: flags.metadata,
        excludeMetadata: flags['exclude-metadata'],
        modifiedBy: flags['modified-by'],
        includeManaged: flags['include-managed'],
        concurrency: flags.concurrency,
        jobsRoot: flags['job-dir'] ?? defaultJobsDir(),
      });
    }

    this.spinner.start(
      messages.getMessage('spinner.scanning', [flags.hours, username])
    );

    const { components, skipped } = await scanForChanges(conn, {
      since,
      includeManaged: flags['include-managed'],
      only: flags.metadata,
      exclude: flags['exclude-metadata'],
      modifiedBy: flags['modified-by'],
      concurrency: flags.concurrency,
      onProgress: ({ scanned, total }) => {
        this.spinner.status = messages.getMessage('spinner.progress', [scanned, total]);
      },
    });

    this.spinner.stop();

    const typeCount = new Set(components.map((c) => c.type)).size;
    const xml = buildPackageXml(components, apiVersion);
    await mkdir(dirname(outputFile), { recursive: true });
    await writeFile(outputFile, xml, 'utf8');

    this.log(messages.getMessage('success', [components.length, typeCount, outputFile]));
    this.log('');
    this.log(messages.getMessage('retrieve-hint', [outputFile]));

    if (skipped.length > 0) {
      this.warn(messages.getMessage('warning.skipped', [skipped.length]));
      for (const s of skipped) this.warn(`  ${s.type}: ${s.reason}`);
    }
    if (components.length === 0) {
      this.warn(messages.getMessage('warning.empty', [flags.hours]));
    }

    return {
      async: false,
      state: 'completed',
      manifestPath: outputFile,
      apiVersion,
      sinceUtc: since.toISOString(),
      hours: flags.hours,
      typeCount,
      componentCount: components.length,
      components,
      skippedTypes: skipped,
    };
  }

  private async dispatchAsync(opts: {
    username: string;
    apiVersion: string;
    sinceUtc: string;
    hours: number;
    outputFile: string;
    metadata?: string[];
    excludeMetadata?: string[];
    modifiedBy?: string;
    includeManaged: boolean;
    concurrency: number;
    jobsRoot: string;
  }): Promise<DeltaManifestResult> {
    const jobId = randomUUID();
    const jobDir = jobDirFor(opts.jobsRoot, jobId);

    const status: JobStatus = {
      jobId,
      state: 'running',
      startedAt: new Date().toISOString(),
      params: {
        username: opts.username,
        apiVersion: opts.apiVersion,
        hours: opts.hours,
        sinceUtc: opts.sinceUtc,
        outputFile: opts.outputFile,
        metadata: opts.metadata,
        excludeMetadata: opts.excludeMetadata,
        modifiedBy: opts.modifiedBy,
        includeManaged: opts.includeManaged,
        concurrency: opts.concurrency,
      },
    };
    await writeStatus(jobDir, status);

    const workerPath = fileURLToPath(new URL('../../worker/runJob.js', import.meta.url));
    const child = spawn(process.execPath, [workerPath, jobDir], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();

    this.log(messages.getMessage('async.started', [opts.hours, opts.username, jobId]));
    this.log(messages.getMessage('async.resume-hint', [jobId]));

    return statusToResult(status, jobDir);
  }
}
