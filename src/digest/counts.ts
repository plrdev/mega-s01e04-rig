import type { NightDigest } from './types.js';

export type NightCounts = { ok: number; retry: number; fail: number };

/** Run-log lines by status for a night. Bad lines and missing nights count as zero. */
export function countNight(digest: NightDigest): NightCounts {
  const counts: NightCounts = { ok: 0, retry: 0, fail: 0 };
  if (digest.kind !== 'read') return counts;
  for (const row of digest.rows) {
    counts.retry += row.retries;
    counts.fail += row.fails;
    counts.ok += row.runs - row.retries - row.fails;
  }
  return counts;
}
