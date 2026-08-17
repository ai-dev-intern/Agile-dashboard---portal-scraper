# IntelX Platform — Backend

Express 4 + Prisma 5 API for the Agile Tracker and the faculty staging queue.

## Running locally

```bash
npm install
cp .env.example .env      # then fill in GROQ_API_KEY if you need the AI routes
npm run db:push           # create the SQLite schema
npm run db:import         # load the 87-story architecture backlog + team
npm run dev               # http://localhost:3001
```

The frontend runs separately with `npm run dev` from the repo root (port 5173).

| Script | Purpose |
|---|---|
| `npm run dev` | Watch-mode API server |
| `npm run db:push` | Sync schema to the database |
| `npm run db:import` | Replace the board with `data/jira-import-backlog.csv` (10 epics, 87 stories, 476 pts) plus 2 carried-over issues, then seed and assign the team |
| `npm run db:seed` | Restore the older 20-issue summary board instead |

## Security

Two controls, both driven by env vars:

- **`ALLOWED_ORIGINS`** — comma-separated CORS allowlist. Requests from any
  other browser origin are rejected. Defaults to the local Vite dev server.
- **`API_KEY`** — when set, every `POST`/`PATCH`/`PUT`/`DELETE` must send it as
  an `x-api-key` header. The frontend reads `VITE_API_KEY` for this.

> **Leaving `API_KEY` unset makes all mutating routes unauthenticated**, including
> `DELETE /api/issues/:id`. That is acceptable on `localhost` only. Set it in
> every deployed environment. This is a stopgap — it is a shared secret, not user
> authentication, and it does not distinguish faculty from students. Real
> role-based auth is tracked as its own backlog story.

## Database: SQLite locally, PostgreSQL in production

Development defaults to a SQLite file (`prisma/dev.db`) so no database server is
needed. **This will not survive a deploy.** On Render, Fly, or any container
host the filesystem is ephemeral, so the board is wiped on every release.

To deploy against Supabase PostgreSQL:

1. In `prisma/schema.prisma`, change the datasource:
   ```prisma
   datasource db {
     provider  = "postgresql"
     url       = env("DATABASE_URL")
     directUrl = env("DIRECT_URL")
   }
   ```
2. Set `DATABASE_URL` (pooled, port 6543) and `DIRECT_URL` (direct, port 5432)
   in the deploy environment. Never commit them.
3. Generate a real migration rather than pushing:
   ```bash
   npx prisma migrate dev --name init
   npx prisma migrate deploy   # in CI / on the host
   ```
4. Re-run `npm run db:import` once against the new database to populate it.

`binaryTargets` in the generator block already covers the Debian and Alpine
OpenSSL 3 targets used by the Docker image.

Postgres is stricter than SQLite about types and identifier casing — run the
full board through `db:import` and load every view once after switching.

## Error handling

All routes run through a global handler. Prisma errors are translated
(`P2025` → 404, `P2002` → 409, `P2003` → 400); anything unrecognised is logged
server-side with a correlation id and returns a generic message in production.
Unmatched paths return a JSON 404 rather than Express's HTML page.

## Referential safety

Modules and cycles cascade to their issues at the schema level, so deleting one
would silently destroy work. Both `DELETE` routes therefore refuse with `409`
while issues still reference the record. Pass `?reassignTo=<id>` to move the
dependent issues first and delete in a single transaction.
