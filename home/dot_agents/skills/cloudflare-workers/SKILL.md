---
name: cloudflare-workers
description: Use when you deploy, configure or debug Cloudflare Workers with wrangler, D1, R2, Queues or Durable Objects. Covers production deploys, secrets, rollback, outbound fetch of user URLs, and debugging a production Worker without reading user data.
compatibility: Requires wrangler (npx wrangler), curl and a Cloudflare login with deploy rights. Agent-neutral.
---

# Cloudflare Workers

The deploy guide of the repository wins over this skill. Get the owner's explicit approval before each production write.

## Deploy to production

Run wrangler from the Worker folder. `CI=1` stops interactive prompts.

1. Run the repository checks and the end-to-end tests of every changed UI first.
2. Record a restore point: `CI=1 npx wrangler d1 time-travel info <binding> --env production`. Keep the bookmark.
3. Apply the migrations: `CI=1 npx wrangler d1 migrations apply <binding> --env production --remote`. A migration must work with the code that is deployed now. Add only. Never edit an applied migration.
4. Build the static assets, if the Worker serves them.
5. Deploy: `CI=1 npx wrangler deploy --env production`. Keep the version ID.
6. Check with `curl`: the page (200), the health route (200), a route that needs a session (401), and the sign-in redirect (302).
7. Record the commit, the version ID and the bookmark where the repository keeps its deploy log.

- Read the Worker name of each environment in the wrangler config. Not every environment adds a suffix.
- The first deploy with a `custom_domain` route creates the DNS record.
- Deploy a Worker that consumes from a queue or binds to a new resource only after the resource exists.

## Secrets

- A deploy fails when a required secret is missing. Set it before the first deploy.
- Generate a secret and pipe it straight into wrangler: `openssl rand -base64 32 | CI=1 npx wrangler secret put <NAME> --env production`.
- Never print a secret. Never put it in a file, a commit, a log or a message.
- Worker secrets are write-only. A lost secret cannot be read back. Rotate it.
- A random placeholder is acceptable when a later step overwrites it, for example an OAuth client secret that a registration tool writes.

## Rollback

- Bad code: deploy the last good commit again. Prefer this to `wrangler rollback`, because a client that compares build versions can reject an old build.
- Bad data: restore D1 to the recorded bookmark. This also removes the writes of users after that point. Ask the owner first.
- A Durable Object stores socket attachments across hibernation. An older build that validates attachments strictly can reject newer fields after a rollback. Write a rollback note when you add a field.

## Rules of the platform

- D1 has no interactive transactions. Put a multi-step write in one `db.batch([...])`.
- A fixed-window rate limit in D1 resets at the window start. A test of it must pin the clock to a window start, or it fails at the boundary.
- A Worker `fetch` to a host in its own zone can go to the zone origin and skip the Worker and the firewall. The `global_fetch_strictly_public` compatibility flag stops that. It also changes how the Worker reaches its own other hostnames, so test those calls first.

## Fetch of a user-given URL

A route that fetches a URL from a user is a server-side request forgery risk. Do all of these:

- Allow `http` and `https` only, the default port only, and no user name or password in the URL.
- Refuse IP literals, `localhost`, single-label hosts, local and reserved names, and your own zones. Normalize the host first: trailing dot, case, percent-encoding.
- Follow redirects by hand (`redirect: "manual"`), at most 3, and check each target again.
- Set one timeout for the whole job, including the body read. Cap the bytes while you stream. Parse only the content type you need.
- Send a fixed `User-Agent`. Never forward the user's cookies or `Authorization` header.
- Add a per-user rate limit. Log the host, the status and the size only, never the full URL.
- Clean the result before you insert it anywhere: control characters, and the syntax characters of the target format.

## Debug a production Worker without user data

1. Tail the Worker for about 25 seconds: `CI=1 timeout 25 npx wrangler tail <worker> --format json > tail.json`.
2. Summarize the method, the path (no query string), the status and the count of each group. Drop log lines that can hold user data.
3. A request rate that no person can cause, at a steady interval, points to a client loop.
4. Query D1 with `SELECT` only, and only metadata: counts, sequence numbers, device or replica IDs, `length()` of a blob, timestamps, rate limit counters. Add a `LIMIT`.
5. Never select a content column. Never paste a content row into a message.
6. Reproduce the pattern locally, and fix it there. After the deploy, tail again and compare the counts.
