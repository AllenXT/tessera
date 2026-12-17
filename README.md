# Tessera

A full-stack photo and video sharing app in TypeScript: post carousels, a home
feed, likes, comments, follows, hashtags, mentions, search and live
notifications. A React web app and a Fastify API share one set of zod schemas,
so the contract between them is checked at compile time.

![Home feed](docs/screenshots/feed-light.webp)

| Post                                            | Profile                                   | Mobile                                  | Dark mode                                |
| ----------------------------------------------- | ----------------------------------------- | --------------------------------------- | ---------------------------------------- |
| ![Post modal](docs/screenshots/post-modal.webp) | ![Profile](docs/screenshots/profile.webp) | ![Mobile](docs/screenshots/mobile.webp) | ![Dark](docs/screenshots/feed-dark.webp) |

## Highlights

- **End-to-end type safety.** Request and response shapes are zod schemas in
  `packages/shared`. The API validates with them, generates its OpenAPI docs
  from them, and the web app's forms and client are typed by them.
- **Direct-to-storage uploads.** The API hands out short-lived presigned PUT
  URLs; browsers send files straight to S3-compatible storage with progress
  bars, so media never passes through the API.
- **Background media pipeline.** A BullMQ worker turns uploads into WebP
  renditions and square thumbnails with sharp, computes
  [blurhash](https://blurha.sh) placeholders, strips EXIF (including GPS
  location), and transcodes video to H.264 MP4 with ffmpeg. Jobs are
  idempotent and retried with backoff.
- **Live notifications.** Likes, comments, follows and mentions are stored in
  Postgres and pushed over Server-Sent Events. Redis pub/sub fans them out,
  so it works with several API replicas behind a load balancer.
- **Correct under concurrency.** Counters (likes, comments, followers) are
  updated in the same transaction as the rows they count, and primary keys
  make double likes or follows impossible. A test fires 20 concurrent likes
  and gets exactly 5.
- **Secure sessions.** argon2id password hashes; revocable server-side
  sessions in `httpOnly`, `SameSite=Lax` cookies (no tokens in
  `localStorage`); Redis-backed rate limits; ownership checked on the server
  for every delete; parameterized queries.
- **Feels like the real thing.** Optimistic likes, saves and follows that roll
  back on failure; double-tap to like; swipeable carousels; posts that open as
  a modal over the grid with their own shareable URL; infinite scroll;
  responsive layout and dark mode.

## Architecture

```mermaid
flowchart LR
    B[Browser<br/>React SPA] -- "/api (JSON, cookie)" --> N[nginx]
    B -- "presigned PUT / GET media" --> S[(S3-compatible<br/>storage)]
    N --> A[API<br/>Fastify]
    A --> P[(Postgres)]
    A --> R[(Redis)]
    A -- "enqueue jobs" --> R
    R -- "BullMQ" --> W[Worker<br/>sharp + ffmpeg]
    W --> S
    W --> P
    A -- "pub/sub → SSE" --> B
```

**Upload flow.** `POST /api/uploads` creates a pending media row and returns a
presigned URL bound to the exact content type and size. The browser PUTs the
file to storage, then calls `/complete`; the API verifies the object exists
with the promised size and enqueues processing. A post can be created right
away: its media shows a "processing" state until the worker finishes.

**Feed.** Fan-out on read with cursor pagination over time-ordered UUIDv7 ids.
See [docs/feed-design.md](docs/feed-design.md) for the trade-offs against
fan-out on write and the hybrid approach used at scale.

## Tech stack

| Layer    | Choices                                                                                    |
| -------- | ------------------------------------------------------------------------------------------ |
| Monorepo | pnpm workspaces, Turborepo, TypeScript (strict), ESLint, Prettier                          |
| Web      | React 19, Vite, React Router, TanStack Query, Tailwind CSS, Radix UI, react-hook-form, zod |
| API      | Node.js, Fastify, fastify-type-provider-zod, OpenAPI/Swagger UI, pino                      |
| Data     | PostgreSQL + Drizzle ORM (migrations, pg_trgm search), Redis                               |
| Jobs     | BullMQ, sharp, blurhash, ffmpeg                                                            |
| Storage  | Any S3-compatible store (RustFS locally, S3 / R2 in production)                            |
| Testing  | Vitest, Testing Library, Playwright; integration tests on real Postgres, Redis and S3      |
| Ops      | Docker multi-stage images, Docker Compose, nginx, GitHub Actions                           |

## Getting started

Requirements: Node 22+, pnpm, Docker (Docker Desktop, OrbStack or Colima).

```bash
pnpm install
docker compose up -d                  # Postgres, Redis, object storage
cp apps/api/.env.example apps/api/.env
pnpm dev                              # API :3000, worker, web :5173
pnpm --filter @tessera/api seed       # optional demo data
```

Open <http://localhost:5173>. Seeded accounts (`maya.lens`, `jonas_walks`,
`ana.cooks`, `theo.climbs`) use the password `tessera-demo`. API docs are at
<http://localhost:3000/api/docs>.

### Everything in containers

```bash
docker compose --profile app up --build
```

The app is served by nginx at <http://localhost:8080>, with the API, worker,
Postgres, Redis and storage behind it.

## Testing

```bash
pnpm lint && pnpm typecheck
pnpm test        # unit + API integration tests (needs `docker compose up -d`)
pnpm e2e         # Playwright, desktop and mobile viewports
```

- **API (25 tests)** run against real services. Each test file gets a freshly
  migrated database and its own Redis key prefix, so files run in parallel.
  They cover auth and sessions, rate limiting, the media pipeline (including
  EXIF stripping and video transcoding), ownership rules, concurrent likes,
  follow counters, cursor pagination under inserts, search ranking, and SSE.
- **Web (5 tests)** cover caption linking and optimistic updates with rollback.
- **End-to-end (4 journeys × 2 viewports)** sign up, upload and post, like,
  comment, follow with a live notification in a second browser, search, and
  auth redirects.

CI runs all of it on every push, plus a job that builds the Docker images,
starts the full stack and seeds it through nginx.

## Project layout

```text
apps/api/          Fastify API and the media worker (two entry points, one image)
  src/routes/      HTTP routes, one file per area
  src/services/    DTO hydration, notifications
  src/jobs/        media processing
  drizzle/         SQL migrations
  test/            integration tests
apps/web/          React SPA
  src/pages/       route components
  src/components/  feed card, post detail, grids, create-post dialog, UI kit
  src/lib/         typed API client, query hooks, uploads
  e2e/             Playwright tests
packages/shared/   zod schemas and caption parsing shared by both apps
docs/              design notes and screenshots
```

## Possible next steps

- Hybrid fan-out-on-write timelines (see the design doc)
- Stories that expire after 24 hours; direct messages over WebSockets
- AI-generated alt text and tags from a small Python service
- OAuth sign-in, email verification and password reset
- Responsive `srcset` renditions and a CDN in front of the media bucket
