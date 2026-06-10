import { Connection } from '@salesforce/core';

/**
 * Subset of the Metadata API `FileProperties` shape we rely on. We define it
 * locally rather than importing jsforce's type so the plugin is insulated from
 * jsforce-node type churn across @salesforce/core majors.
 */
export type FileProperties = {
  type: string;
  fullName: string;
  fileName?: string;
  lastModifiedDate?: string;
  lastModifiedByName?: string;
  manageableState?: string;
  namespacePrefix?: string;
};

/** Subset of a `DescribeMetadataObject` entry from `metadata.describe()`. */
type DescribeMetadataObject = {
  xmlName: string;
  inFolder?: boolean;
  childXmlNames?: string[];
};

type DescribeMetadataResult = {
  metadataObjects: DescribeMetadataObject[];
};

export type ListMetadataQuery = { type: string; folder?: string };

/** A single changed component that will become a `<members>` entry. */
export type ChangedComponent = {
  type: string;
  member: string;
  lastModifiedDate: string;
  lastModifiedBy: string;
};

/** A metadata type that could not be listed (reported, not fatal). */
export type SkippedType = { type: string; reason: string };

export type ScanOptions = {
  /** Look-back window cutoff. Components modified at/after this instant are kept. */
  since: Date;
  /** When false, components from managed packages (namespaced) are excluded. */
  includeManaged: boolean;
  /** If non-empty, restrict the scan to exactly these metadata type names. */
  only?: string[];
  /** Metadata type names to skip entirely. */
  exclude?: string[];
  /** If set, keep only components whose lastModifiedByName matches (case-insensitive). */
  modifiedBy?: string;
  /** Max concurrent listMetadata calls. */
  concurrency?: number;
  /** Optional progress callback (type name just completed, running totals). */
  onProgress?: (info: { type: string; scanned: number; total: number }) => void;
};

export type ScanResult = {
  components: ChangedComponent[];
  skipped: SkippedType[];
};

// Folder-based types must be enumerated folder-by-folder. The folder metadata
// type name differs from the content type for email templates.
const FOLDER_TYPE_NAME: Record<string, string> = {
  EmailTemplate: 'EmailFolder',
  Report: 'ReportFolder',
  Dashboard: 'DashboardFolder',
  Document: 'DocumentFolder',
};

const MAX_QUERIES_PER_LIST = 3; // Metadata API hard limit per list() call.

/**
 * Scan a target org for every component modified within the look-back window,
 * across all metadata types reported by `metadata.describe()` (plus their child
 * types so field/listView/webLink changes are captured, not just object-level).
 */
export async function scanForChanges(conn: Connection, opts: ScanOptions): Promise<ScanResult> {
  const apiVersion = conn.getApiVersion();
  const describe = (await conn.metadata.describe(apiVersion)) as unknown as DescribeMetadataResult;

  const folderTypes: string[] = [];
  const simpleTypes: string[] = [];

  for (const obj of describe.metadataObjects ?? []) {
    if (obj.inFolder) {
      folderTypes.push(obj.xmlName);
    } else {
      simpleTypes.push(obj.xmlName);
    }
    // Child types (CustomField, ListView, ValidationRule, ...) are individually
    // listable and carry their own lastModifiedDate.
    for (const child of obj.childXmlNames ?? []) {
      simpleTypes.push(child);
    }
  }

  const only = normalizeSet(opts.only);
  const exclude = normalizeSet(opts.exclude);

  const keepType = (name: string): boolean => {
    if (exclude?.has(name.toLowerCase())) return false;
    if (only && !only.has(name.toLowerCase())) return false;
    return true;
  };

  const selectedSimple = dedupe(simpleTypes).filter(keepType);
  const selectedFolder = dedupe(folderTypes).filter(keepType);

  const components: ChangedComponent[] = [];
  const skipped: SkippedType[] = [];
  const totalTypes = selectedSimple.length + selectedFolder.length;
  let scanned = 0;

  const collect = (props: FileProperties[]): void => {
    for (const p of props) {
      if (!matchesFilters(p, opts)) continue;
      components.push({
        type: p.type,
        member: p.fullName,
        lastModifiedDate: p.lastModifiedDate ?? '',
        lastModifiedBy: p.lastModifiedByName ?? '',
      });
    }
  };

  // --- Simple (non-folder) types: batch up to 3 per list() call ---
  const batches = chunk(
    selectedSimple.map((type) => ({ type })),
    MAX_QUERIES_PER_LIST
  );

  await runPool(batches, opts.concurrency ?? 5, async (queries) => {
    try {
      collect(await listMetadata(conn, queries, apiVersion));
    } catch (err) {
      for (const q of queries) skipped.push({ type: q.type, reason: errMessage(err) });
    } finally {
      scanned += queries.length;
      for (const q of queries) opts.onProgress?.({ type: q.type, scanned, total: totalTypes });
    }
  });

  // --- Folder types: list folders first, then each folder's contents ---
  await runPool(selectedFolder, opts.concurrency ?? 5, async (type) => {
    try {
      collect(await listFolderType(conn, type, apiVersion));
    } catch (err) {
      skipped.push({ type, reason: errMessage(err) });
    } finally {
      scanned += 1;
      opts.onProgress?.({ type, scanned, total: totalTypes });
    }
  });

  components.sort(
    (a, b) => a.type.localeCompare(b.type) || a.member.localeCompare(b.member)
  );
  skipped.sort((a, b) => a.type.localeCompare(b.type));

  return { components, skipped };
}

async function listFolderType(
  conn: Connection,
  type: string,
  apiVersion: string
): Promise<FileProperties[]> {
  const folderType = FOLDER_TYPE_NAME[type] ?? `${type}Folder`;
  const folders = await listMetadata(conn, [{ type: folderType }], apiVersion);

  const out: FileProperties[] = [];
  // The folders themselves can be newly created/modified — keep them too.
  out.push(...folders.map((f) => ({ ...f, type })));

  const contentQueries = folders.map((f) => ({ type, folder: f.fullName }));
  const batched = chunk(contentQueries, MAX_QUERIES_PER_LIST);
  for (const queries of batched) {
    out.push(...(await listMetadata(conn, queries, apiVersion)));
  }
  return out;
}

async function listMetadata(
  conn: Connection,
  queries: ListMetadataQuery[],
  apiVersion: string
): Promise<FileProperties[]> {
  const res = (await conn.metadata.list(queries, apiVersion)) as unknown;
  if (!res) return [];
  return (Array.isArray(res) ? res : [res]) as FileProperties[];
}

function matchesFilters(p: FileProperties, opts: ScanOptions): boolean {
  if (!p.fullName || !p.lastModifiedDate) return false;

  if (!opts.includeManaged && isManaged(p)) return false;

  const modified = new Date(p.lastModifiedDate);
  if (Number.isNaN(modified.getTime()) || modified < opts.since) return false;

  if (opts.modifiedBy) {
    const by = (p.lastModifiedByName ?? '').toLowerCase();
    if (by !== opts.modifiedBy.toLowerCase()) return false;
  }
  return true;
}

function isManaged(p: FileProperties): boolean {
  if (p.namespacePrefix) return true;
  return p.manageableState != null && p.manageableState !== 'unmanaged';
}

// --- small utilities -------------------------------------------------------

function normalizeSet(values?: string[]): Set<string> | undefined {
  if (!values || values.length === 0) return undefined;
  return new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean));
}

function dedupe(values: string[]): string[] {
  return [...new Set(values)];
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Run `worker` over `items` with at most `limit` concurrent executions. */
async function runPool<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const size = Math.max(1, Math.min(limit, items.length));
  const runners = Array.from({ length: size }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await worker(items[index]);
    }
  });
  await Promise.all(runners);
}

function errMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
