import { ChangedComponent, SkippedType } from './deltaScanner.js';

/**
 * The `--json` result shape, shared by `generate` and `resume`. Stable public
 * API: add fields freely; renames/removals are major-version breaking changes.
 */
export type DeltaManifestResult = {
  /** True when the scan was dispatched to a detached background job. */
  async: boolean;
  /** Present for async runs: the background job identifier. */
  jobId?: string;
  /** Present for async runs: directory holding the job's status.json. */
  jobDir?: string;
  /** running while a background scan is in flight; completed/failed once done. */
  state: 'running' | 'completed' | 'failed';
  manifestPath: string;
  apiVersion: string;
  sinceUtc: string;
  hours: number;
  typeCount: number;
  componentCount: number;
  components: ChangedComponent[];
  skippedTypes: SkippedType[];
  /** Present when state is 'failed'. */
  error?: string;
};
