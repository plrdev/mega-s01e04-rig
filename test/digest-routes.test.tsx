import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { DigestRow } from '../src/digest/types.js';

type DigestJson = { night: string; rows: DigestRow[]; badLines: number };

const line = (job: string, status: string, owner: string | null, error: string | null = null, at = '2026-11-01T01:00:00+01:00') =>
  JSON.stringify({ at, job, status, owner, error });

const MIXED = '2026-11-01';
const EMPTY = '2026-11-02';
const BAD = '2026-11-03';
const MISSING = '2026-11-04';

let dir: string;
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'rig-digest-routes-'));
  writeFileSync(
    join(dir, `${MIXED}.jsonl`),
    [
      line('zeta/ok', 'ok', null),
      line('alpha/flaky', 'retry', 'ines', 'timeout'),
      line('alpha/flaky', 'retry', 'ines', 'timeout'),
      line('alpha/flaky', 'retry', 'ines', 'timeout'),
      line('alpha/flaky', 'ok', 'ines'),
      line('mid/broken', 'fail', 'sam', 'boom'),
      line('beta/fine', 'ok', 'ines'),
    ].join('\n') + '\n',
  );
  writeFileSync(join(dir, `${EMPTY}.jsonl`), '');
  writeFileSync(
    join(dir, `${BAD}.jsonl`),
    [line('b/job', 'ok', 'ines'), '{not json', line('a/job', 'ok', 'sam')].join('\n') + '\n',
  );
  app = createApp({ adapter: 'shim', installed: '2026-10-29T14:06:00+01:00', beatEverySeconds: 60, runsDir: dir });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const page = async (night: string) => {
  const res = await app.request(`/digest/${night}`);
  return { res, html: await res.text() };
};
const json = async (night: string) => {
  const res = await app.request(`/api/digest/${night}`);
  return { res, body: (await res.json()) as DigestJson };
};

describe('GET /digest/:night', () => {
  it('renders heading, bad-line count and one row per job in job order', async () => {
    const { res, html } = await page(MIXED);
    expect(res.status).toBe(200);
    expect(html).toContain(`<h1>digest ${MIXED}</h1>`);
    expect(html).toMatch(/<p[^>]*>bad lines: 0<\/p>/);
    expect(html).toContain('<table');
    expect(html).not.toContain('nothing ran');
    const jobs = ['alpha/flaky', 'beta/fine', 'mid/broken', 'zeta/ok'];
    const positions = jobs.map((j) => html.indexOf(j));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('renders null owner as a dash and marks retry/fail rows with warn', async () => {
    const { html } = await page(MIXED);
    expect(html).toContain('—');
    expect(html.match(/class="warn"/g)).toHaveLength(2);
    const rowOf = (job: string) => html.split('<tr').find((r) => r.includes(job)) ?? '';
    expect(rowOf('alpha/flaky')).toContain('class="warn"');
    expect(rowOf('mid/broken')).toContain('class="warn"');
    expect(rowOf('beta/fine')).not.toContain('class="warn"');
    expect(rowOf('zeta/ok')).not.toContain('class="warn"');
    expect(rowOf('zeta/ok')).toContain('—');
  });

  it('answers 404 for a night with no file', async () => {
    const { res, html } = await page(MISSING);
    expect(res.status).toBe(404);
    expect(html).toContain(`no run log for ${MISSING}`);
  });

  it('says nothing ran for an empty night', async () => {
    const { res, html } = await page(EMPTY);
    expect(res.status).toBe(200);
    expect(html).toContain(`<h1>digest ${EMPTY}</h1>`);
    expect(html).toContain('nothing ran');
    expect(html).not.toContain('<table');
  });

  it('counts a bad line and still shows the good rows', async () => {
    const { res, html } = await page(BAD);
    expect(res.status).toBe(200);
    expect(html).toMatch(/<p[^>]*>bad lines: 1<\/p>/);
    expect(html).toContain('a/job');
    expect(html).toContain('b/job');
    expect(html.indexOf('a/job')).toBeLessThan(html.indexOf('b/job'));
  });
});

describe('GET /api/digest/:night', () => {
  it('returns the night, its rows and the bad line count', async () => {
    const { res, body } = await json(MIXED);
    expect(res.status).toBe(200);
    expect(body.night).toBe(MIXED);
    expect(body.badLines).toBe(0);
    expect(body.rows.map((r) => r.job)).toEqual(['alpha/flaky', 'beta/fine', 'mid/broken', 'zeta/ok']);
    expect(body.rows[0]).toMatchObject({ owner: 'ines', runs: 4, retries: 3, fails: 0, lastStatus: 'ok', lastError: 'timeout' });
    expect(body.rows[3]).toMatchObject({ job: 'zeta/ok', owner: null, lastError: null });
  });

  it('answers 404 with an error body for a night with no file', async () => {
    const res = await app.request(`/api/digest/${MISSING}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'no run log', night: MISSING });
  });

  it('returns no rows for an empty night', async () => {
    const { res, body } = await json(EMPTY);
    expect(res.status).toBe(200);
    expect(body).toEqual({ night: EMPTY, rows: [], badLines: 0 });
  });

  it('counts a bad line and keeps the good rows', async () => {
    const { res, body } = await json(BAD);
    expect(res.status).toBe(200);
    expect(body.badLines).toBe(1);
    expect(body.rows.map((r) => r.job)).toEqual(['a/job', 'b/job']);
  });
});

describe('page and JSON agree', () => {
  it.each([MIXED, BAD])('lists the same jobs in the same order for %s', async (night) => {
    const { html } = await page(night);
    const { body } = await json(night);
    const fromPage = body.rows
      .map((r) => ({ job: r.job, at: html.indexOf(r.job) }))
      .sort((a, b) => a.at - b.at)
      .map((r) => r.job);
    expect(body.rows.every((r) => html.includes(r.job))).toBe(true);
    expect(fromPage).toEqual(body.rows.map((r) => r.job));
  });
});
