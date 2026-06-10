import { expect } from 'chai';
import { Connection } from '@salesforce/core';
import { scanForChanges, FileProperties } from '../../src/core/deltaScanner.js';

/**
 * Build a stub Connection whose metadata.describe/list return canned data, so
 * the scanner's filtering and grouping logic can be exercised without an org.
 */
function stubConnection(
  describe: { metadataObjects: Array<{ xmlName: string; inFolder?: boolean; childXmlNames?: string[] }> },
  byType: Record<string, FileProperties[]>
): Connection {
  return {
    getApiVersion: () => '60.0',
    getUsername: () => 'test@example.com',
    metadata: {
      describe: async () => describe,
      list: async (queries: Array<{ type: string; folder?: string }>) =>
        queries.flatMap((q) => byType[q.type] ?? []),
    },
  } as unknown as Connection;
}

const NOW = new Date('2026-05-31T12:00:00.000Z');
const recent = '2026-05-31T11:00:00.000Z'; // 1h ago
const old = '2026-05-20T11:00:00.000Z'; // ~11 days ago

function prop(p: Partial<FileProperties>): FileProperties {
  return { type: 'ApexClass', fullName: 'X', lastModifiedDate: recent, ...p };
}

describe('scanForChanges', () => {
  const since = new Date(NOW.getTime() - 24 * 60 * 60 * 1000);

  it('keeps only components modified within the window', async () => {
    const conn = stubConnection(
      { metadataObjects: [{ xmlName: 'ApexClass' }] },
      {
        ApexClass: [
          prop({ fullName: 'FreshClass', lastModifiedDate: recent }),
          prop({ fullName: 'StaleClass', lastModifiedDate: old }),
        ],
      }
    );

    const { components } = await scanForChanges(conn, { since, includeManaged: false });

    expect(components.map((c) => c.member), 'only the fresh class should remain').to.deep.equal([
      'FreshClass',
    ]);
  });

  it('excludes managed/namespaced components by default and includes them when asked', async () => {
    const make = () =>
      stubConnection(
        { metadataObjects: [{ xmlName: 'ApexClass' }] },
        {
          ApexClass: [
            prop({ fullName: 'Local' }),
            prop({ fullName: 'pkg__Managed', namespacePrefix: 'pkg', manageableState: 'installed' }),
          ],
        }
      );

    const excluded = await scanForChanges(make(), { since, includeManaged: false });
    expect(excluded.components.map((c) => c.member), 'managed component filtered out').to.deep.equal([
      'Local',
    ]);

    const included = await scanForChanges(make(), { since, includeManaged: true });
    expect(included.components.length, 'managed component retained when flagged').to.equal(2);
  });

  it('expands child types and groups results by type', async () => {
    const conn = stubConnection(
      { metadataObjects: [{ xmlName: 'CustomObject', childXmlNames: ['CustomField'] }] },
      {
        CustomObject: [prop({ type: 'CustomObject', fullName: 'Account' })],
        CustomField: [prop({ type: 'CustomField', fullName: 'Account.My_Field__c' })],
      }
    );

    const { components } = await scanForChanges(conn, { since, includeManaged: false });
    const types = components.map((c) => c.type);
    expect(types, 'child type CustomField should be scanned').to.include('CustomField');
    expect(types, 'parent type CustomObject should be scanned').to.include('CustomObject');
  });

  it('honors the exclude list', async () => {
    const conn = stubConnection(
      { metadataObjects: [{ xmlName: 'ApexClass' }, { xmlName: 'Profile' }] },
      {
        ApexClass: [prop({ fullName: 'Keep' })],
        Profile: [prop({ type: 'Profile', fullName: 'Admin' })],
      }
    );

    const { components } = await scanForChanges(conn, {
      since,
      includeManaged: false,
      exclude: ['Profile'],
    });
    expect(components.map((c) => c.type), 'Profile should be excluded').to.not.include('Profile');
  });
});
