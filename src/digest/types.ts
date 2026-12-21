/** Status of one run log line. */
export type RunStatus = 'ok' | 'retry' | 'fail';

/** One job's night, built from the lines of `runs/<night>.jsonl` that parsed. */
export type DigestRow = {
  /** The `job` field, e.g. `fixtures/refresh`. Unique within a night. */
  job: string;
  /** The `owner` of the job's last line; `null` when that line says `null` (render as `—`). */
  owner: string | null;
  /** Number of lines for this job (every status counts). Always 1 or more. */
  runs: number;
  /** Number of lines for this job with status `retry`. */
  retries: number;
  /** Number of lines for this job with status `fail`. `runs - retries - fails` is the `ok` count. */
  fails: number;
  /** Status of the job's last line. */
  lastStatus: RunStatus;
  /** `error` of the most recent line for this job that has one, even if a later line is `ok`; `null` when no line has one. */
  lastError: string | null;
  /** `at` of the job's first line, verbatim, offset kept (e.g. `2026-10-29T01:30:00+01:00`). Never converted to UTC. */
  firstAt: string;
  /** `at` of the job's last line, verbatim, offset kept. Never converted to UTC. */
  lastAt: string;
};

/**
 * The result of reading one night. "First" and "last" follow line order in the file.
 * - `missing`: no file for that night, or `night` is not `YYYY-MM-DD`. The page returns 404.
 * - `read`: the file exists. `rows` is empty for an empty file (render "nothing ran").
 */
export type NightDigest =
  | { kind: 'missing'; night: string }
  | {
      kind: 'read';
      night: string;
      /** One row per job, sorted by `job`. */
      rows: DigestRow[];
      /**
       * Number of non-blank lines that did not parse: bad JSON, a missing or mistyped field
       * (`at`, `job`, `status`, `owner`), or an unknown status. Blank lines are ignored, not counted.
       */
      badLines: number;
    };

/** Reads `<runsDir>/<night>.jsonl`. Synchronous, never throws for bad lines, never writes. */
export type ReadNight = (runsDir: string, night: string) => NightDigest;
