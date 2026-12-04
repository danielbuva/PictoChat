# Historical Node and Convex transport probe

The historical probe compared the private Node relay with a Convex mutation and a reactive room query. The current private relay uses Cloudflare Durable Objects. The matched loopback benchmark covers delivery, fanout and resuming after hibernation. [Current benchmark](../scripts/benchmark-private-relay.mjs) · [Worker and Node measurements](DEPLOYMENT.md#loopback-load-and-cost-estimate)

To run the current Worker benchmark, build the client and start Wrangler's local test environment in one terminal. Run the load script in a second terminal.

```sh
npm run build -w client -- --manifest
npx wrangler dev --local --env test --ip 127.0.0.1 --port 8787 --inspector-port 0
# In another terminal
node scripts/benchmark-private-relay.mjs http://127.0.0.1:8787 --keepalive=fixed --verify-hibernation
```

Both historical transports validate the same generated PictureChat drawing through the shared protocol parser. Each participant gets a separate client connection. The sender and peers receive the acknowledged sequence from the relay or the committed Convex query result.

## Reproduce the historical probe on macOS or Linux

Create a detached checkout of `b6918f0`, which contains the Node runtime and the matching protocol. Run the historical commands there with Node 22 or newer.

```bash
git worktree add --detach ../dualscreen-node-probe b6918f0
cd ../dualscreen-node-probe
npm ci
npm run build -w server
npm --prefix scripts/transport-probe ci
npm --prefix scripts/transport-probe run probe
```

The probe starts the real relay bundle and a credential-free anonymous Convex project in a fresh temporary directory. It downloads the pinned Convex backend on startup, type-checks the Convex functions, runs both profiles, prints JSON, and stops the subprocesses. The two Convex listeners and the relay bind to `127.0.0.1` on ports 33170–33172. Set `TRANSPORT_PROBE_PORT` to an alternate first port if needed. Add `-- --quick` for a smoke run with fewer connections and sends. [Convex local deployments](https://docs.convex.dev/cli/local-deployments)

## Method and scope

The [recorded run](ARCHITECTURE.md#realtime-transport-decision) used an Apple M2 Pro with Node 26.11.0, Convex CLI and SDK 1.46.0, and the native Convex backend release `precompiled-2026-11-30-e48d3c8`. The shared codec encoded a 228×48 zigzag as 688 base64 bytes.

- **One room.** Two participants alternate 24 sends at 900 ms intervals between drawings. Twenty-four peer deliveries and 24 two-participant fanouts are measured.
- **Many rooms.** Two hundred participants join 50 independent rooms, four per room. The harness sends one drawing every 50 ms, round-robin across rooms and senders, for 300 drawings, 900 peer deliveries and 300 four-participant fanouts.
- **Delivery.** Elapsed time from the sender invoking its transport to the peer's receive callback. Complete fanout measures the last arrival for each drawing, including the sender. The same monotonic clock timestamps all clients. Percentiles use the nearest rank. The harness checks every drawing's room, data, sequence, unique delivery and acknowledgement.
- **Recovery.** Two participants race writes to an empty room, then one disconnects while the other sends two more drawings. The disconnected participant reconnects from its last sequence and receives both missed drawings in order. Resending an existing identifier returns its original sequence. The next new drawing advances the sequence once. The relay additionally checks that resume preserves the participant identity. Convex exercises re-subscribing with a remembered cursor in the probe client. The query returns a 64-drawing tail and the client skips sequences it already received.

The Convex test writes a room counter and a drawing atomically. It reuses the mutation result for retries keyed by room and drawing ID. Its reactive query returns a bounded snapshot, which can cover multiple committed drawings when updates are coalesced. The relay validates, sequences and forwards drawings with its existing in-memory state machine. Its resume grace period, age of retained history and session-wide deduplication come from the Node relay at that revision. [Relay protocol](NETWORKING.md)

These are Node clients on one machine. Delivery figures exclude browser rendering, the internet, TLS termination and hosted Convex queueing. The 50-room load exercises concurrent connections and progressive fanout over a brief run. It cannot establish hosted capacity, long-session stability, browser wake-up behavior, recovery after exceeding the replay window, or recovery across relay restarts. The isolated Convex database stores generated drawings throughout each run and is deleted with the scratch directory. An application using durable drawing transport would need membership authorization, explicit retention and deletion, and production usage measurements.

## Historical Convex Free-plan estimates

Convex Free uses the S16 tier, with 1,000 concurrent sessions, 16 concurrent queries and 16 concurrent mutations per deployment. Team allowances include 1 million function calls per month, 0.5 GB database storage including indexes, and 1 GB/month database I/O. A changed query result delivered to a subscriber counts as a function call even when subscribers can share cached query execution. [Convex limits](https://docs.convex.dev/production/state/limits) · [Convex subscription batching example](https://stack.convex.dev/batched-replay-component)

Budget roughly `drawings × (1 + subscribed participants)` calls when every drawing produces one update per participant. This includes the writer's subscription. Batch delivery can reduce calls. Joins, reconnects, other functions and moderation use the same allowance. The matched load's 20 drawings/second with four subscribers per room projects to 100 calls/second, or 2.8 hours of that aggregate load to use 1 million calls before other traffic. One 16-person room with each member sending once per 30 seconds uses about 32,640 calls per hour under these assumptions, or about 31 active room-hours per month. Treat these figures as planning estimates. The local deployment does not provide hosted billable usage data.

For the snapshot query, a full 64-drawing tail at 1 KiB per stored drawing reads about 64 KiB of drawing rows per uncached recomputation before metadata, writes and index I/O. At that size, roughly 15,000 uncached full-tail recomputations could consume 1 GB of monthly I/O on their own. The rate of cache reuse, actual row size and index I/O decide which cap arrives first. A cloud proof would need to meter these directly.
