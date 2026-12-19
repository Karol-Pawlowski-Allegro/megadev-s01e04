import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { RigConfig } from '../src/config.js';
import type { DigestRow } from '../src/digest/types.js';

const night = '2026-10-28';

describe('digest routes', () => {
  let runsDir: string;
  let config: RigConfig;

  beforeEach(async () => {
    runsDir = await mkdtemp(join(tmpdir(), 'rig-digest-routes-'));
    config = {
      adapter: 'shim',
      installed: '2026-10-29T14:06:00+01:00',
      beatEverySeconds: 60,
      runsDir,
    };
  });

  afterEach(async () => {
    await rm(runsDir, { recursive: true, force: true });
  });

  it('serves the page and the same job order as a direct JSON rows array', async () => {
    await writeNight([
      event('2026-10-28T02:00:00+01:00', 'zeta', 'retry', 'zoe', 'timed out'),
      event('2026-10-28T01:00:00+01:00', 'alpha', 'ok', null),
      event('2026-10-28T02:01:00+01:00', 'zeta', 'retry', 'zoe', 'timed out again'),
      event('2026-10-28T02:02:00+01:00', 'zeta', 'retry', 'zoe', 'timed out again'),
      event('2026-10-28T02:05:00+01:00', 'zeta', 'fail', 'zoe', 'still timed out'),
    ]);

    const app = createApp(config);
    const [pageResponse, jsonResponse] = await Promise.all([
      app.request(`/digest/${night}`),
      app.request(`/api/digest/${night}`),
    ]);

    expect(pageResponse.status).toBe(200);
    expect(jsonResponse.status).toBe(200);
    const page = await pageResponse.text();
    const rows = (await jsonResponse.json()) as DigestRow[];
    expect(Array.isArray(rows)).toBe(true);
    expect(rows).toEqual([
      {
        job: 'alpha',
        owner: null,
        runs: 1,
        retries: 0,
        lastStatus: 'ok',
        lastError: null,
        firstAt: '2026-10-28T01:00:00+01:00',
        lastAt: '2026-10-28T01:00:00+01:00',
      },
      {
        job: 'zeta',
        owner: 'zoe',
        runs: 4,
        retries: 3,
        lastStatus: 'fail',
        lastError: 'still timed out',
        firstAt: '2026-10-28T02:00:00+01:00',
        lastAt: '2026-10-28T02:05:00+01:00',
      },
    ]);
    expect(page).toContain('alpha');
    expect(page).toContain('zeta');
    expect(page).toContain('still timed out');
    expect(page.indexOf('alpha')).toBeLessThan(page.indexOf('zeta'));
  });

  it('returns 404 from both routes when the night has no file', async () => {
    const app = createApp(config);
    const [pageResponse, jsonResponse] = await Promise.all([
      app.request('/digest/2099-01-01'),
      app.request('/api/digest/2099-01-01'),
    ]);

    expect(pageResponse.status).toBe(404);
    expect(jsonResponse.status).toBe(404);
  });

  it('renders an existing empty night and returns an empty rows array', async () => {
    await writeNight([]);

    const app = createApp(config);
    const [pageResponse, jsonResponse] = await Promise.all([
      app.request(`/digest/${night}`),
      app.request(`/api/digest/${night}`),
    ]);

    expect(pageResponse.status).toBe(200);
    expect(await pageResponse.text()).toContain('nothing ran');
    expect(jsonResponse.status).toBe(200);
    expect(await jsonResponse.json()).toEqual([]);
  });

  it('still serves valid rows when the night contains a bad line', async () => {
    await writeFile(
      join(runsDir, `${night}.jsonl`),
      `${JSON.stringify(event('2026-10-28T01:00:00+01:00', 'alpha', 'ok', 'amy'))}\nnot json\n`,
    );

    const app = createApp(config);
    const [pageResponse, jsonResponse] = await Promise.all([
      app.request(`/digest/${night}`),
      app.request(`/api/digest/${night}`),
    ]);

    expect(pageResponse.status).toBe(200);
    expect(jsonResponse.status).toBe(200);
    const page = await pageResponse.text();
    const rows = (await jsonResponse.json()) as DigestRow[];
    expect(page).toContain('alpha');
    expect(rows.map(({ job }) => job)).toEqual(['alpha']);
  });

  async function writeNight(events: object[]) {
    const contents = events.map((value) => JSON.stringify(value)).join('\n');
    await writeFile(join(runsDir, `${night}.jsonl`), contents === '' ? '' : `${contents}\n`);
  }
});

function event(at: string, job: string, status: 'ok' | 'retry' | 'fail', owner: string | null, error?: string) {
  return { at, job, status, owner, ...(error === undefined ? {} : { error }) };
}
