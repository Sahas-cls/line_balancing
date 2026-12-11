# LineIQ: Line balancing

React + Tailwind + TanStack Query front end, Express + Prisma + MySQL back end. The UX follows
`C:\Sahas\lineBalancing\prototype\LineIQ_Prototype_v3.html`.

| Path | Stack |
|---|---|
| `api/` | Node 22, Express 5, TypeScript, Prisma 6, zod, MySQL 8 (WAMP) |
| `web/` | React 19, Vite 6, Tailwind 3, TanStack Query 5, React Router 6, lucide-react |
| `mobile/` | Flutter 3.35 Operator Skill Assessment app (time studies). Same API and database, see `mobile/README.md` |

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

Two containers, started together by `docker-compose.yml`. MySQL is **not** in Docker: the API uses the MySQL
service already running on the host machine.

| Service | Image | What it does |
|---|---|---|
| `web` | `web/Dockerfile` (nginx) | Serves the React build and forwards `/api` to the API. The only published port. |
| `api` | `api/Dockerfile` (Node 22) | Applies pending Prisma migrations on every start, then runs the API. Internal only. |

```bash
cp .env.docker.example .env      # set DATABASE_URL; WEB_PORT defaults to 8080
docker compose up -d --build     # build images, start, migrate the host database
docker compose ps                # both should be "healthy"
# open http://<server>:8080
```

`DATABASE_URL` points at the host as `host.docker.internal`, e.g.
`mysql://lineiq:<password>@host.docker.internal:3306/line_balancing`. Inside a container, `localhost` is the
container itself, not the host. The host's MySQL must:

- listen on the network, not only 127.0.0.1 (`bind-address = 0.0.0.0` or `*` in `my.ini` / `my.cnf`)
- use **InnoDB** (`default-storage-engine=InnoDB` under `[mysqld]`)
- have a user that may connect from the Docker network. An account limited to `localhost` (WAMP's
  `root@localhost`) can be refused. A dedicated account is better:

```sql
CREATE USER 'lineiq'@'%' IDENTIFIED BY '<strong password>';
GRANT ALL PRIVILEGES ON line_balancing.* TO 'lineiq'@'%';
```

URL-encode special characters in the password (`@` -> `%40`, `#` -> `%23`, `:` -> `%3A`). If port 3306 is
reachable from other machines, limit it in the firewall.

Day to day:

```bash
docker compose logs -f api               # API and migration output
git pull && docker compose up -d --build # deploy a new version (migrations run on start)
docker compose down                      # stop; the data is in the host MySQL and is not touched
```

Migrations are applied to the host database on every start, so back it up (`mysqldump`) before deploying a
version with new migrations.

Notes:
- Migrations live in `api/prisma/migrations/` and must be committed (`.gitignore` excludes other `*.sql`).
- Behind HTTPS or a different host name, set `PUBLIC_URL` in `.env`.
- `.env` holds the database password: never commit it.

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
