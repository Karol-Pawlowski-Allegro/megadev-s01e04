import type { Digest } from '../digest/types.js';

export function DigestPage({ digest, night }: { digest: Digest; night: string }) {
  return (
    <>
      <h1>digest · {night}</h1>
      <dl class="digest-summary">
        <div><dt>ok events</dt><dd>{digest.counts.ok}</dd></div>
        <div><dt>retry events</dt><dd class={digest.counts.retry > 0 ? 'warn' : undefined}>{digest.counts.retry}</dd></div>
        <div><dt>fail events</dt><dd class={digest.counts.fail > 0 ? 'warn' : undefined}>{digest.counts.fail}</dd></div>
        <div><dt>bad lines</dt><dd class={digest.badLines > 0 ? 'warn' : undefined}>{digest.badLines}</dd></div>
      </dl>
      {digest.rows.length === 0 ? (
        <p class="mute">nothing ran</p>
      ) : (
        <div class="table-scroll">
          <table class="digest-table">
            <thead>
              <tr>
                <th scope="col">job</th>
                <th scope="col">owner</th>
                <th scope="col">runs</th>
                <th scope="col">retries</th>
                <th scope="col">last status</th>
                <th scope="col">last error</th>
                <th scope="col">first</th>
                <th scope="col">last</th>
              </tr>
            </thead>
            <tbody>
              {digest.rows.map((row) => (
                <tr>
                  <td>{row.job}</td>
                  <td>{row.owner ?? '—'}</td>
                  <td>{row.runs}</td>
                  <td class={row.retries >= 3 ? 'warn' : undefined}>{row.retries}</td>
                  <td class={row.lastStatus === 'fail' ? 'warn' : undefined}>{row.lastStatus}</td>
                  <td class="digest-error">{row.lastError ?? '—'}</td>
                  <td>{row.firstAt}</td>
                  <td>{row.lastAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
