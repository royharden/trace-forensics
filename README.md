# Trace Forensics

Support operators need to know which call delayed a refund and which call drove the bill. Trace Forensics records model and tool callbacks, groups them by request, and shows duration, cost, errors and budget alerts on one timeline.

## Try a ticket

With Node 24 or newer, run `npm test` for the full synthetic journey. No install, model key, database or external service is required. Run `npm start` for the interactive console. Open the printed loopback address, paste the key from the indicated local file and select **Run synthetic ticket**. Use `PORT` to change the default 22000. Stop the test before opening the console on the same port.

Import [example.json](example.json). Ticket 041 spent 974 of 1,199 ms in a failed billing lookup. The retry took 94 ms. Triage accounted for the entire estimated $0.016800. Select **Mark reviewed** to acknowledge this request without changing the underlying evidence.

![Request timeline showing a slow failed billing lookup and the cost of triage](demo.png)

## How it works

1. [Recorder](tracing.mjs) wraps an asynchronous operation, measures wall duration with a monotonic clock, rethrows failures and never records callback arguments, results or exception text. Each retry gets its own span.
2. [Server](server.mjs) checks the session capability before accepting a trace. The [importer](src/lib/importers.ts) also recognizes earlier native steps, OpenAI messages and JSONL events. Legacy call markers are inferred. Known ISO start times are relative to request start or the first timestamp. Missing duration, outcome and price stay unknown.
3. The [store](store.mjs) keeps independent in-memory owner maps. The [timeline](ui.js) derives incidents from the owner’s spans. Review state belongs to the containing request. There is no shared incident ID or diagnosis service.

### Integration contract

Use [example.json](example.json) for support triage, incident replay and router accounting. POST the JSON to `/runs` with an Authorization header using the Bearer scheme and the session key. GET `/runs` or `/runs/{run_id}` returns the owner’s summaries or request. POST `/runs/{run_id}/ack` marks the request reviewed. POST `/demo` runs synthetic callbacks.

Map a synthetic refund ticket to an opaque run_id. Wrap classification in a model call and evidence lookup in a tool call. Each name and ID uses 1–48 ASCII letters, digits, dots, underscores or hyphens. Avoid personal identifiers. Use the array index within the request as span ID. Record start offset and duration ms in whole milliseconds, status ok or error, and usdMicro in nonnegative millionths of USD or null for unknown. The router supplies its own price and the incident consumer joins on run ID and span index. No peer service was contacted.

```js
import { recorder } from './tracing.mjs'
const trace = recorder('refund-42')
try {
  const route = await trace.call('model', 'triage', 12000, classify)
  await trace.call('tool', 'lookup', 0, () => lookup(route))
} finally {
  // Supply the snapshot to the authenticated importer, even on failure.
  await submit(trace.snapshot())
}
```

Provide classify, lookup and submit in the calling application. The bundled demo uses timed local stand-ins. A reported amount is an estimate supplied by the producer, never a verified provider charge. Unknown prices make the task total unknown. Known amounts still count toward the session limit. Wall latency is the latest span end from time zero, so parallel calls are not added twice.

## Evaluation

The previous workflow required manually reading imported steps. The original importer dropped duration and price in a native tool probe and had no span budget detector. Before tuning, the targets were full coverage, at least 90% precision and recall, no missed failures and no cross-owner reads. [Eight fixed cases](cases.json) encode ID, model and tool milliseconds, respective microdollars, tool failure and expected spike names. The [test](check.mjs) submits them over loopback. A spike means at least 500 ms or $0.010000 on one span. Error counts are separate.

Node 24.22.1, `npm test`, simulated inputs and costs. Results for the local console release 1.0.0 follow.

| Request | Elapsed ms | USD | Flagged calls | Errors |
|---|---:|---:|---|---:|
| normal | 200 | 0.002000 | none | 0 |
| slow | 1050 | 0.002300 | lookup | 0 |
| price | 260 | 0.014000 | triage | 0 |
| both | 1080 | 0.012000 | triage, lookup | 1 |
| edge | 999 | 0.009999 | lookup | 0 |
| failed | 155 | 0.001000 | none | 1 |
| missing | 220 | unknown | none | 0 |
| equal | 220 | 0.010000 | triage | 0 |

Captured 16/16 spans and 2/2 errors. Precision and recall were both 6/6 with zero false alarms or misses. The baseline had no alerts, so its precision was undefined and recall was 0/6 by design. Median elapsed time was 240 ms and nearest-rank p95 was 1,080 ms across eight tasks. Simulated alert lag from flagged span end to task completion was 0, 160, 900, 0, 0 and 100 ms (median 50 ms). This excludes transport and processing. A separate measured callback run took 757 ms, 85 ms in triage and 672 ms in lookup, with $0.012000 simulated cost. Scheduler timing varies.

These small boundary cases verify rules, not production precision. Delayed uploads delay detection. No inference, provider billing, learned anomaly model or automated diagnosis is involved.

## Operate and recover

- Use synthetic traces only on a trusted local machine. Keep the temporary key file private and remove it after shutdown. Reload to lock the view. Restart to invalidate keys and clear all in-memory records. Reimport original fixtures to recover.
- Each key allows 64 requests in storage, 32 spans per request, 64 KiB per upload, one active upload and $1 of reported known cost. An invalid key returns 401, a foreign ID 404, a duplicate 409, oversize input 413 and a busy or exhausted session 429. Check the list before retrying a lost response. Unknown prices and client-supplied totals cannot enforce a real spending budget.
- Run `npm run build` then `node dist/check.mjs` to verify a self-contained local build. Use `npm run preview` to serve it. Stop the process and restore the previous tested local build to roll back. Extend the detector in tracing.mjs and add labelled cases before changing thresholds.
- This edition continues the original Trace Forensics importer and type definitions. It replaces the hosted UI entry point with a local timeline. The old React sources are retained for history. Their cloud integrations are retired. The proposed deny-all function replacements and database revocation require separate authorized deployment and verification. Applying SQL alone cannot disable a service-role handler. Never expose the console on a shared network.
