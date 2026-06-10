import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { Org } from '@salesforce/core';
import { scanForChanges } from '../core/deltaScanner.js';
import { buildPackageXml } from '../core/packageXml.js';
import { JobStatus, readStatus, writeStatus } from '../core/jobStore.js';

/**
 * Run a previously-queued job to completion: authenticate to the stored org,
 * scan, write the manifest, and record the outcome in status.json. Never
 * throws — failures are captured in the status file for `resume` to surface.
 *
 * Invoked out-of-process by `generate --async` as:
 *   node lib/worker/runJob.js <jobDir>
 */
export async function runJob(jobDir: string): Promise<void> {
  let status: JobStatus;
  try {
    status = await readStatus(jobDir);
  } catch {
    // No status file to update — nothing we can do but exit.
    return;
  }

  try {
    const org = await Org.create({ aliasOrUsername: status.params.username });
    const conn = org.getConnection(status.params.apiVersion);

    const { components, skipped } = await scanForChanges(conn, {
      since: new Date(status.params.sinceUtc),
      includeManaged: status.params.includeManaged,
      only: status.params.metadata,
      exclude: status.params.excludeMetadata,
      modifiedBy: status.params.modifiedBy,
      concurrency: status.params.concurrency,
    });

    const xml = buildPackageXml(components, status.params.apiVersion);
    await mkdir(dirname(status.params.outputFile), { recursive: true });
    await writeFile(status.params.outputFile, xml, 'utf8');

    status.state = 'completed';
    status.finishedAt = new Date().toISOString();
    status.result = {
      manifestPath: status.params.outputFile,
      typeCount: new Set(components.map((c) => c.type)).size,
      componentCount: components.length,
      components,
      skippedTypes: skipped,
    };
  } catch (err) {
    status.state = 'failed';
    status.finishedAt = new Date().toISOString();
    status.error = err instanceof Error ? err.message : String(err);
  }

  await writeStatus(jobDir, status);
}

// Standalone entry point when spawned as a detached child process.
const invokedDirectly =
  process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (invokedDirectly) {
  const jobDir = process.argv[2];
  if (!jobDir) {
    process.exit(1);
  }
  void runJob(jobDir).then(
    () => process.exit(0),
    () => process.exit(1)
  );
}
