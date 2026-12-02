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
