import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readNight } from '../src/digest/read-night.js';
import type { DigestRow, NightDigest } from '../src/digest/types.js';

function rowsOf(digest: NightDigest): DigestRow[] {
  if (digest.kind !== 'read') throw new Error(`expected a read night, got ${digest.kind}`);
  return digest.rows;
}

describe('readNight on runs/2026-10-28.jsonl', () => {
  const digest = readNight('runs', '2026-10-28');
  const row = (job: string) => rowsOf(digest).find((r) => r.job === job);

  it('reads 5 jobs sorted by job and counts the 1 bad line', () => {
    expect(rowsOf(digest).map((r) => r.job)).toEqual([
      'digest/render',
      'fixtures/refresh',
      'lane/sync',
      'notes/backup',
      'rig/rotate-logs',
    ]);
    expect(digest).toMatchObject({ kind: 'read', night: '2026-10-28', badLines: 1 });
  });

  it('counts runs and retries per job', () => {
    expect(row('fixtures/refresh')).toEqual({
      job: 'fixtures/refresh',
      owner: 'rook',
      runs: 4,
      retries: 3,
      fails: 0,
      lastStatus: 'ok',
      lastError: 'upstream 503',
      firstAt: '2026-10-29T01:30:00+01:00',
      lastAt: '2026-10-29T01:37:00+01:00',
    });
    expect(row('lane/sync')).toMatchObject({
      runs: 8,
      retries: 1,
      lastStatus: 'ok',
      firstAt: '2026-10-28T23:00:06+01:00',
      lastAt: '2026-10-29T05:00:04+01:00',
    });
  });

  it('keeps the failure and its error', () => {
    expect(row('notes/backup')).toMatchObject({ runs: 1, fails: 1, lastStatus: 'fail', lastError: 'quota exceeded', owner: 'lane-07' });
  });

  it('keeps a row whose owner is null', () => {
    expect(row('digest/render')).toMatchObject({ owner: null, runs: 1, lastStatus: 'ok', lastError: null });
  });
});

describe('readNight edge cases', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rig-digest-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const night = (name: string, text: string) => {
    writeFileSync(join(dir, `${name}.jsonl`), text);
    return readNight(dir, name);
  };

  it('reports a night with no file as missing', () => {
    expect(readNight(dir, '2026-01-01')).toEqual({ kind: 'missing', night: '2026-01-01' });
  });

  it('reports a night that is not a date as missing', () => {
    expect(readNight(dir, '../runs/2026-10-28')).toEqual({ kind: 'missing', night: '../runs/2026-10-28' });
  });

  it('reads an empty file as a night with no rows', () => {
    expect(night('2026-01-02', '')).toEqual({ kind: 'read', night: '2026-01-02', rows: [], badLines: 0 });
  });

  it('counts lines that do not parse, ignores blank lines', () => {
    const ok = '{"at":"2026-01-03T01:00:00+02:00","job":"a","status":"ok","owner":"x"}';
    const text = [
      ok,
      '',
      'not json',
      '[]',
      '{"at":"2026-01-03T01:00:00+02:00","job":"a","status":"done","owner":"x"}',
      '{"at":"2026-01-03T01:00:00+02:00","job":"a","status":"ok"}',
      '{"job":"a","status":"ok","owner":"x"}',
      '{"at":"2026-01-03T01:00:00+02:00","job":"a","status":"ok","owner":"x","error":42}',
      '',
    ].join('\n');
    const digest = night('2026-01-03', text);
    expect(digest).toMatchObject({ kind: 'read', badLines: 6 });
    expect(rowsOf(digest)).toEqual([
      {
        job: 'a',
        owner: 'x',
        runs: 1,
        retries: 0,
        fails: 0,
        lastStatus: 'ok',
        lastError: null,
        firstAt: '2026-01-03T01:00:00+02:00',
        lastAt: '2026-01-03T01:00:00+02:00',
      },
    ]);
  });
});
