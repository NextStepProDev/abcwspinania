---
paths:
  - "deploy/nginx.conf"
  - "deploy/docker-compose.prod.yml"
  - "deploy/.env.example"
---

<!-- Topic: the production performance profile and how to repeat it. -->

## Performance profile (Profil wydajności)

Measured 03.12.2026 on version 0.13.2, on a clone of production built on a
developer Mac. Full report with every number: Mateusz's private notes
(`ABC-profil-wydajnosci-2026-12-03.pdf`), outside git. Here: what a change
must not break, and how to measure again.

### What limits the site

- **Until 03.12.2026: nginx's connections to the application.** Without
  `keepalive` nginx opened a new TCP connection per request and closed it
  itself; each held a local port in `TIME_WAIT` for 60 s. 28 232 ports
  (`ip_local_port_range 32768–60999`, the same on the server) / 60 s ≈ **470
  requests a second**, then 502 (`connect() failed (99: Address not
  available)`) while the CPU still had headroom. On the clone the run ended
  at exactly 28 231 served requests — twice. Fixed by the `abc_app` upstream
  in `nginx.conf` (the reasons and the `keepalive_timeout` rule are in its
  comment): 0% errors and 1419 req/s through the real config over HTTPS,
  instead of 52% served.
- **Now: the one core.** The application, Postgres and nginx share it. On the
  clone (×0.59 ≈ production, see below): cached pages ~1400–1700 req/s,
  pages rendered on every request (`/kursy`, `/terminarz`, `/galeria`,
  `/aktualnosci`, `/opinie`, `/kontakt`, `/logowanie` — they read
  `searchParams`, which turns off ISR) ~80–87 req/s.
- **Memory is not the limit.** Application peak 585 of 1024 MiB (the cgroup
  counter; its highest sample came with 23 photos through the image optimiser
  at once, cold cache); page floods 200–500 MiB;
  Postgres 145 of 512 MiB. No leak over 10 minutes at 80 req/s (the heap
  floor after Mark-Compact flat at ~74 MB).
- **Login is the cheapest overload.** Payload hashes with PBKDF2-SHA256,
  600 000 iterations: 75 ms per login on the clone, ~13 logins a second fill
  the core (production ~8). nginx allows 5 a minute per address, so it takes
  about a hundred addresses.
- **Cloudflare does not cache HTML** (`cf-cache-status: DYNAMIC`, also with
  `s-maxage`). Every page view reaches the server; only photos are cached.
- **nginx: one worker, 1024 connections** (`worker_processes auto` on one
  core, the image's default `nginx.conf`, not ours). Above that nginx refuses
  at once (`worker_connections are not enough`). Every request in flight
  takes two: from the visitor and to the application.

### How to measure again

- **The numbers belong to the configuration**: `APP_MEM_LIMIT`,
  `NODE_MAX_OLD_SPACE_SIZE`, the Postgres profile, the number of cores and
  `nginx.conf`. A change to any of them invalidates the profile.
- **The clone:** the image by digest (`docker inspect abcwspinania-app-prod`
  on the server), the limits from the server's `deploy/.env`, the newest
  nightly dump from `/backups/db` (check the end-of-dump marker), row counts
  compared with production.
- **⚠️ One core with `cpuset`, not `--cpus`.** `--cpus=1` limits time but
  leaves 8 cores visible: `nproc`, `os.availableParallelism()` and nginx's
  `worker_processes auto` would see 8 (8 workers, 8192 connections) and the
  connection limit would never show. With `cpuset` check `nproc` = 1 in the
  container. The application, Postgres and nginx on the SAME core, the load
  generator (k6) on the others. nginx with `worker_processes 1` explicitly.
- **Through the real `deploy/nginx.conf`, over HTTPS** (self-signed
  certificates under the file names from the config, the container with the
  network alias `szkolawspinaczkowa.pl`). A bare proxy block or a request
  straight to port 3000 hides both nginx limits above.
- **The conversion factor:** the same request to `/` from inside the
  container, 30 times, on both sides. 03.12.2026: production 12.67 ms, clone
  7.5 ms — **the clone is faster** (an Ampere core is ~1.7× slower than an
  M2 Pro core for Node), so clone throughput × 0.59. In Next Step Pro it was
  the other way round — measure, do not assume.
- **A leak shows as a rising floor**, not a rising peak: `node --trace-gc
  server.js` (the flag is refused in `NODE_OPTIONS`), heap after Mark-Compact
  per minute.
- Production: reads only (limits, image digest, backups list, the dump, 30
  requests). The clone and the copy of the data are deleted after the
  measurement — the dump will hold participants' data once bookings start.
