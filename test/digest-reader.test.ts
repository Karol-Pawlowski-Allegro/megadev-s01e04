import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readNight } from '../src/digest/reader.js';
import type { ReadNight } from '../src/digest/types.js';

const night = '2026-10-28';
const firstAt = '2026-10-28T23:00:00+01:00';
const lastAt = '2026-10-29T02:00:00+01:00';
const event = { at: firstAt, job: 'lane/sync', status: 'ok', owner: 'rook' };
const emptyDigest = { rows: [], badLines: 0, counts: { ok: 0, retry: 0, fail: 0 } };
const tempDirs: string[] = [];

function runsDir(contents?: string, date = night): string {
  const dir = mkdtempSync(join(tmpdir(), 'rig-digest-reader-'));
  tempDirs.push(dir);
  if (contents !== undefined) writeFileSync(join(dir, `${date}.jsonl`), contents);
  return dir;
}

function jsonl(events: unknown[]): string {
  return events.map((value) => JSON.stringify(value)).join('\n');
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('readNight', () => {
  it('conforms to the shared synchronous API and reads the real night without changing it', () => {
    const reader: ReadNight = readNight;
    const digest = reader('runs', night);
    expect(digest?.badLines).toBe(1);
    expect(digest?.counts).toEqual({ ok: 10, retry: 4, fail: 1 });
    expect(digest?.rows.map((row) => row.job)).toEqual([
      'digest/render', 'fixtures/refresh', 'lane/sync', 'notes/backup', 'rig/rotate-logs',
    ]);
    expect(digest?.rows.find((row) => row.job === 'fixtures/refresh')).toEqual({
      job: 'fixtures/refresh', owner: 'rook', runs: 4, retries: 3,
      lastStatus: 'ok', lastError: 'upstream 503',
      firstAt: '2026-10-29T01:30:00+01:00', lastAt: '2026-10-29T01:37:00+01:00',
    });
    expect(digest?.rows.find((row) => row.job === 'digest/render')?.owner).toBeNull();
    expect(digest?.rows.find((row) => row.job === 'notes/backup')?.lastStatus).toBe('fail');
  });

  it('distinguishes a missing night or directory from an empty file', () => {
    const dir = runsDir('');
    expect(readNight(dir, night)).toEqual(emptyDigest);
    expect(readNight(dir, '2026-10-29')).toBeNull();
    expect(readNight(join(dir, 'missing'), night)).toBeNull();
  });

  it.each([
    '../2026-10-28', '/2026-10-28', '2026-10-28/extra', '2026-10-28.jsonl',
    '2026-1-28', '2026-10-28\n', '', '2026-00-01', '2026-13-01',
    '2026-10-00', '2026-04-31', '2026-02-29',
  ])('rejects invalid date filename %j', (date) => {
    const dir = runsDir();
    expect(readNight(dir, date)).toBeNull();
  });

  it('accepts a leap day but rejects an impossible day even when its file exists', () => {
    const dir = runsDir('', '2028-02-29');
    writeFileSync(join(dir, '2026-02-29.jsonl'), jsonl([event]));
    expect(readNight(dir, '2028-02-29')).toEqual(emptyDigest);
    expect(readNight(dir, '2026-02-29')).toBeNull();
  });

  it('aggregates all events per job, sorts rows, and keeps timestamp offsets', () => {
    const dir = runsDir(jsonl([
      { ...event, job: 'z-job', status: 'fail', error: 'failed' },
      { ...event, job: 'a-job', owner: null },
      { ...event, job: 'z-job', status: 'retry', error: 'retrying' },
      { ...event, at: lastAt, job: 'z-job', owner: null },
    ]));
    expect(readNight(dir, night)).toEqual({
      rows: [
        { job: 'a-job', owner: null, runs: 1, retries: 0, lastStatus: 'ok',
          lastError: null, firstAt, lastAt: firstAt },
        { job: 'z-job', owner: null, runs: 3, retries: 1, lastStatus: 'ok',
          lastError: 'retrying', firstAt, lastAt },
      ],
      badLines: 0,
      counts: { ok: 2, retry: 1, fail: 1 },
    });
  });

  it('preserves the latest nonempty error through recovery and empty errors', () => {
    const dir = runsDir(jsonl([
      { ...event, status: 'fail', error: 'first failure' },
      { ...event, status: 'retry', error: 'latest failure' },
      event,
      { ...event, error: '' },
      { ...event, at: lastAt, error: '  ' },
    ]));
    expect(readNight(dir, night)?.rows[0]).toEqual({
      job: event.job, owner: event.owner, runs: 5, retries: 1,
      lastStatus: 'ok', lastError: 'latest failure', firstAt, lastAt,
    });
  });

  it('counts malformed JSON and invalid records without losing valid events', () => {
    const malformed: unknown[] = [
      null, [], 'text', 42, true, {},
      { ...event, at: null }, { ...event, at: 'not a timestamp' },
      { ...event, job: null }, { ...event, job: '  ' },
      { ...event, status: 'unknown' }, { ...event, status: null },
      { ...event, owner: undefined }, { ...event, owner: 42 },
      { ...event, error: 42 }, { ...event, error: null },
    ];
    const dir = runsDir(`${JSON.stringify(event)}\n{broken\n${jsonl(malformed)}\n${JSON.stringify(event)}`);
    const digest = readNight(dir, night);
    expect(digest?.badLines).toBe(malformed.length + 1);
    expect(digest?.counts).toEqual({ ok: 2, retry: 0, fail: 0 });
    expect(digest?.rows).toHaveLength(1);
    expect(digest?.rows[0].runs).toBe(2);
  });

  it('handles CRLF, blank lines, and a final event without a trailing newline', () => {
    const dir = runsDir(`\r\n  \r\n${JSON.stringify(event)}\r\n${JSON.stringify(event)}`);
    const digest = readNight(dir, night);
    expect(digest?.badLines).toBe(0);
    expect(digest?.rows[0].runs).toBe(2);
    expect(digest?.counts).toEqual({ ok: 2, retry: 0, fail: 0 });
  });

  it('returns an empty digest with a bad line count for wholly malformed input', () => {
    const dir = runsDir('broken\nnull\n');
    expect(readNight(dir, night)).toEqual({ ...emptyDigest, badLines: 2 });
  });

  it('does not hide filesystem failures as a missing night', () => {
    const dir = runsDir();
    mkdirSync(join(dir, `${night}.jsonl`));
    expect(() => readNight(dir, night)).toThrow();
  });
});
