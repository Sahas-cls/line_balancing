# LineIQ: Line balancing

React + Tailwind + TanStack Query front end, Express + Prisma + MySQL back end. The UX follows
`C:\Sahas\lineBalancing\prototype\LineIQ_Prototype_v3.html`.

| Path | Stack |
|---|---|
| `api/` | Node 22, Express 5, TypeScript, Prisma 6, zod, MySQL 8 (WAMP) |
| `web/` | React 19, Vite 6, Tailwind 3, TanStack Query 5, React Router 6, lucide-react |

## Setup

```bash
npm install                      # from the repo root (npm workspaces)
cp api/.env.example api/.env     # DATABASE_URL points at WAMP: mysql://root:@localhost:3306/line_balancing
npm run db:migrate               # apply prisma/migrations
npm run db:seed                  # factories, lines, styles, machine types, OBD operations of style 10356563
npm run dev                      # API on :4000, web on http://localhost:5173 (Vite proxies /api)
```

MySQL must use **InnoDB** (foreign keys and transactions). In WAMP, add `default-storage-engine=InnoDB` under
`[mysqld]` in `my.ini` and restart MySQL.

## Docker deployment (test server)

Three containers, started together by `docker-compose.yml`:

| Service | Image | What it does |
|---|---|---|
| `web` | `web/Dockerfile` (nginx) | Serves the React build and forwards `/api` to the API. The only published port. |
| `api` | `api/Dockerfile` (Node 22) | Applies pending Prisma migrations on every start, then runs the API. Internal only. |
| `db` | `mysql:8.4` | InnoDB, utf8mb4. Data in the `db-data` volume. Internal only. |

```bash
cp .env.docker.example .env      # set MYSQL_PASSWORD and MYSQL_ROOT_PASSWORD; WEB_PORT defaults to 8080
docker compose up -d --build     # build images, start, wait for MySQL, migrate
docker compose ps                # all three should be "healthy"
# open http://<server>:8080
```

Day to day:

```bash
docker compose logs -f api               # API and migration output
git pull && docker compose up -d --build # deploy a new version (migrations run on start)
docker compose down                      # stop; data stays in the db-data volume
docker compose down -v                   # stop AND delete the database (test reset)
```

The database starts empty apart from operation grades A, B and C. Create factories and lines, then use
**Skill matrix → Import Excel**. To copy a local database instead:

```bash
mysqldump -u root line_balancing > dump.sql   # on the dev machine (WAMP)
docker compose exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" line_balancing' < dump.sql
```

Notes:
- Migrations live in `api/prisma/migrations/` and must be committed (`.gitignore` excludes other `*.sql`).
- Behind HTTPS or a different host name, set `PUBLIC_URL` in `.env`.
- `.env` holds the database passwords: never commit it.

## Master setup: how the pages are built

Each master is **one config file**. A factory on each side turns it into a full page or a full REST resource.

```
web/src/features/master/
  page-factory.tsx     createMasterPage(config): header, tabs, filters, search, sortable table, pagination,
                       add/edit modal, delete dialog with in-use checks, toasts with Undo
  types.ts             MasterConfig, FieldDef, ColumnDef, FilterDef
  configs/*.tsx        factories, lines, operators, styles, operations, machine-types
  registry.ts          config -> page component;  nav.ts  sidebar + tab order
api/src/master/
  resource.ts          createResourceRouter(def): list / options / get / create / update /
                       delete-check / delete / restore
  resources/*.ts       one definition per master: zod schema, search, sorts, filters, blockers
```

List state is in the URL (`?q=&page=&size=&sort=&dir=&styleId=`), so refresh, Back and shared links keep the view.
Paging, search and sorting run in MySQL.

To add a master: add a Prisma model, a `resources/x.ts` (register it in `api/src/master/index.ts`), a
`configs/x.tsx` (register it in `registry.ts` and `nav.ts`).

## Rules the masters follow

- **Codes are fixed once created** (factory code, style number, EPF, op number, machine code). The API ignores them on update.
- **Soft delete.** Rows get `deleted_at`, so references and history stay intact. Every delete can be undone from the toast.
  Re-adding a deleted code brings back that record with the new values.
- **Delete is refused while in use**, with the reason: factory with lines, line with operators, style that a line is
  running, machine type used by operations. Deleting a style also deletes its operations, and restoring it brings them back.
- **Inactive** (untick *Active*) is the way to stop using a record but keep it.
