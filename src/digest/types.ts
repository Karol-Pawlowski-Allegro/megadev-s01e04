export type RunStatus = 'ok' | 'retry' | 'fail';

export type DigestRow = {
  job: string;
  owner: string | null;
  runs: number;
  retries: number;
  lastStatus: RunStatus;
  lastError: string | null;
  firstAt: string;
  lastAt: string;
};

export type Digest = {
  rows: DigestRow[];
  badLines: number;
  counts: Record<RunStatus, number>;
};

// A missing night is distinct from an existing, empty log.
export type ReadNight = (runsDir: string, night: string) => Digest | null;
