import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'chai';
import { execCmd, TestSession } from '@salesforce/cli-plugins-testkit';
import { DeltaManifestResult } from '../../../src/commands/deltamanifest/generate.js';

describe('deltamanifest generate NUT', () => {
  let session: TestSession;

  before(async () => {
    session = await TestSession.create({
      scratchOrgs: [{ setDefault: true, config: 'config/project-scratch-def.json' }],
      project: { name: 'deltamanifest-nut' },
    });
  });

  after(async () => {
    await session?.clean();
  });

  it('writes a manifest and returns a typed JSON contract', () => {
    const outputFile = join(session.dir, 'manifest', 'delta.xml');
    const result = execCmd<DeltaManifestResult>(
      `deltamanifest generate --hours 720 --output-file ${outputFile} --json`,
      { ensureExitCode: 0 }
    ).jsonOutput?.result;

    expect(result, 'result should be present').to.exist;
    expect(result, 'manifestPath echoes the output file').to.have.property(
      'manifestPath',
      outputFile
    );
    expect(result?.hours, 'hours echoed back').to.equal(720);
    expect(result?.sinceUtc, 'cutoff timestamp present').to.be.a('string');
    expect(result?.components, 'components is an array').to.be.an('array');
    expect(existsSync(outputFile), 'package.xml file should exist on disk').to.be.true;

    const xml = readFileSync(outputFile, 'utf8');
    expect(xml, 'is a valid package.xml root').to.contain(
      '<Package xmlns="http://soap.sforce.com/2006/04/metadata">'
    );
    expect(xml, 'pins a version').to.match(/<version>\d+\.0<\/version>/);
  });

  it('dispatches an async job and resumes to completion', () => {
    const jobDir = join(session.dir, 'jobs');
    const outputFile = join(session.dir, 'manifest', 'async.xml');

    const start = execCmd<DeltaManifestResult>(
      `deltamanifest generate --hours 720 --output-file ${outputFile} --async --job-dir ${jobDir} --json`,
      { ensureExitCode: 0 }
    ).jsonOutput?.result;

    expect(start?.async, 'start should be flagged async').to.be.true;
    expect(start?.state, 'job starts in running state').to.equal('running');
    expect(start?.jobId, 'a job id is returned').to.be.a('string');

    const resumed = execCmd<DeltaManifestResult>(
      `deltamanifest resume --job-id ${start?.jobId} --job-dir ${jobDir} --wait 5 --json`,
      { ensureExitCode: 0 }
    ).jsonOutput?.result;

    expect(resumed?.state, 'job should finish within the wait window').to.equal('completed');
    expect(existsSync(outputFile), 'manifest written by the background worker').to.be.true;
  });

  it('fails cleanly with no authenticated org', () => {
    const result = execCmd('deltamanifest generate --target-org nope@nowhere.test --json', {
      ensureExitCode: 1,
    }).jsonOutput;
    expect(result?.status, 'non-zero status on auth failure').to.equal(1);
  });
});
