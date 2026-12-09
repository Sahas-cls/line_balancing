/**
 * Resource factory: builds the same REST endpoints for every master from a small definition,
 * the backend counterpart of web/src/features/master/page-factory.tsx.
 *
 *   GET    /                    paged list   ?q= &page= &pageSize= &sort= &dir= + resource filters
 *   GET    /options             {value,label} list for <select>s (live rows only)
 *   GET    /:id                 one row
 *   POST   /                    create (re-adding a deleted code restores that record with the new values)
 *   PUT    /:id                 update (fields in `lockedOnEdit` are ignored)
 *   PATCH  /:id                 change only the `inlineFields` sent (inline edit in the list)
 *   GET    /:id/delete-check    what blocks a delete, or what else a delete changes
 *   DELETE /:id                 soft delete; 409 IN_USE while something still refers to it
 *   POST   /:id/restore         undo a delete
 */
import { Router } from 'express';
import { z, type AnyZodObject } from 'zod';
import { HttpError, validationError, zodFields, type FieldErrors } from '../lib/errors.js';
import { capitalize } from '../lib/text.js';

type Where = Record<string, unknown>;
type Dir = 'asc' | 'desc';

/** The part of a Prisma model delegate the factory uses. */
export interface Delegate {
  findMany(args?: any): Promise<any[]>;
  findFirst(args?: any): Promise<any>;
  count(args?: any): Promise<number>;
  create(args: any): Promise<any>;
  update(args: any): Promise<any>;
}

export interface BaseRow {
  id: number;
  deletedAt: Date | null;
  isActive?: boolean;
}

export interface ResourceDef<Row extends BaseRow> {
  /** URL segment under /api/master, e.g. 'machine-types'. */
  path: string;
  /** Singular noun for messages, e.g. 'machine type'. */
  single: string;
  delegate: Delegate;
  /** Business key. `scope` makes it unique per parent, e.g. op number per style. */
  key: { field: string; scope?: string[] };
  include?: Record<string, unknown>;
  /** Columns searched by ?q=. Dotted paths search a relation: 'line.name'. */
  searchFields: string[];
  /** ?sort= values and the Prisma orderBy each produces. */
  sorts: Record<string, (dir: Dir) => unknown>;
  defaultSort: string;
  /** Numeric query filters, e.g. ?styleId=3. */
  filters?: Record<string, (id: number) => Where>;
  schema: AnyZodObject;
  lockedOnEdit?: string[];
  toDto(row: Row): unknown;
  /** Fields that may be changed one at a time from the list (PATCH /:id); validated by the same schema. */
  inlineFields?: string[];
  /** List only: DTOs with figures that need other rows (e.g. an operation's MAN LVL needs its style's line SMV). */
  decorate?(rows: Row[]): Promise<unknown[]>;
  /** 'factory AVS · Avissawella plant' */
  describe(row: Row): string;
  optionLabel(row: Row): string;
  /** Cross-record checks (references exist and are not deleted). Also run before a restore. */
  validate?(data: Record<string, unknown>): Promise<FieldErrors>;
  /** Reasons a delete is refused. Empty means it may be deleted. */
  blockers?(row: Row): Promise<string[]>;
  /** What else a delete changes, shown in the confirmation. */
  impact?(row: Row): Promise<string>;
  /** Extra fields set on create (and on re-creating a deleted key), e.g. a computed position. */
  prepareCreate?(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Runs after a create or a re-create. */
  afterCreate?(row: Row): Promise<void>;
  softDelete?(row: Row, at: Date): Promise<void>;
  restore?(row: Row): Promise<void>;
  /** Totals for the list header. Receives the filters but not the search. */
  summary?(where: Where): Promise<Record<string, number>>;
}

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.string().optional(),
  dir: z.enum(['asc', 'desc']).default('asc'),
});

const idParam = z.coerce.number().int().positive();

/** 'line.name' + q -> { line: { name: { contains: q } } } (MySQL collation makes it case-insensitive). */
function contains(path: string, q: string): Where {
  return path
    .split('.')
    .reverse()
    .reduce<Where>((inner, key) => ({ [key]: inner }), { contains: q } as Where);
}

export function createResourceRouter<Row extends BaseRow>(def: ResourceDef<Row>) {
  const router = Router();
  const Single = capitalize(def.single);
  const include = def.include;
  const alive: Where = { deletedAt: null };

  const parseBody = <S extends AnyZodObject>(schema: S, body: unknown): z.infer<S> => {
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) throw validationError(zodFields(parsed.error));
    return parsed.data;
  };

  const parseId = (raw: string) => {
    const id = idParam.safeParse(raw);
    if (!id.success) throw new HttpError(404, `${Single} not found`, 'NOT_FOUND');
    return id.data;
  };

  function filterWhere(query: Record<string, unknown>): Where[] {
    return Object.entries(def.filters ?? {}).flatMap(([param, build]) => {
      const raw = query[param];
      if (raw == null || raw === '') return [];
      const id = Number(raw);
      if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, `${param} must be a positive whole number`, 'VALIDATION');
      return [build(id)];
    });
  }

  const orderBy = (sort: string | undefined, dir: Dir) => {
    const build = def.sorts[sort ?? ''] ?? def.sorts[def.defaultSort]!;
    return [build(dir), { id: dir }].flat();
  };

  async function findAlive(raw: string): Promise<Row> {
    const row = await def.delegate.findFirst({ where: { id: parseId(raw), ...alive }, include });
    if (!row) throw new HttpError(404, `${Single} not found. It may have been deleted.`, 'NOT_FOUND');
    return row;
  }

  async function checkRefs(data: Record<string, unknown>) {
    const errors = def.validate ? await def.validate(data) : {};
    if (Object.keys(errors).length) throw validationError(errors);
  }

  const blockersOf = async (row: Row) => (def.blockers ? def.blockers(row) : []);

  /* ---------- list ---------- */
  router.get('/', async (req, res) => {
    const p = listQuery.parse(req.query);
    const filters = filterWhere(req.query);
    const search = p.q ? [{ OR: def.searchFields.map((f) => contains(f, p.q!)) }] : [];
    const where = { AND: [alive, ...filters, ...search] };
    const [rows, total, summary] = await Promise.all([
      def.delegate.findMany({
        where,
        include,
        orderBy: orderBy(p.sort, p.dir),
        skip: (p.page - 1) * p.pageSize,
        take: p.pageSize,
      }),
      def.delegate.count({ where }),
      def.summary?.({ AND: [alive, ...filters] }),
    ]);
    res.json({
      data: def.decorate ? await def.decorate(rows) : rows.map((r) => def.toDto(r)),
      meta: { page: p.page, pageSize: p.pageSize, total, pageCount: Math.max(1, Math.ceil(total / p.pageSize)) },
      summary,
    });
  });

  /* ---------- options for selects ---------- */
  router.get('/options', async (req, res) => {
    const rows: Row[] = await def.delegate.findMany({
      where: { AND: [alive, ...filterWhere(req.query)] },
      include,
      orderBy: orderBy(undefined, 'asc'),
      take: 1000,
    });
    res.json({ data: rows.map((r) => ({ value: r.id, label: def.optionLabel(r), inactive: r.isActive === false })) });
  });

  /* ---------- one ---------- */
  router.get('/:id', async (req, res) => {
    res.json({ data: def.toDto(await findAlive(req.params.id)) });
  });

  /* ---------- create ---------- */
  router.post('/', async (req, res) => {
    const data = parseBody(def.schema, req.body);
    await checkRefs(data);

    const keyWhere = Object.fromEntries([def.key.field, ...(def.key.scope ?? [])].map((k) => [k, data[k]]));
    const existing: Row | null = await def.delegate.findFirst({ where: keyWhere });
    if (existing && !existing.deletedAt) {
      const msg = `${Single} ${(existing as unknown as Record<string, unknown>)[def.key.field]} already exists`;
      throw new HttpError(409, msg, 'DUPLICATE', { [def.key.field]: msg });
    }
    const full = def.prepareCreate ? { ...data, ...(await def.prepareCreate(data)) } : data;
    const row: Row = existing
      ? await def.delegate.update({ where: { id: existing.id }, data: { ...full, deletedAt: null }, include })
      : await def.delegate.create({ data: full, include });
    if (def.afterCreate) await def.afterCreate(row);
    res.status(201).json({ data: def.toDto(row), restored: Boolean(existing) });
  });

  /* ---------- update ---------- */
  const updateSchema = def.lockedOnEdit?.length
    ? def.schema.omit(Object.fromEntries(def.lockedOnEdit.map((k) => [k, true as const])))
    : def.schema;

  router.put('/:id', async (req, res) => {
    const existing = await findAlive(req.params.id);
    const data = parseBody(updateSchema, req.body);
    await checkRefs({ ...(existing as unknown as Record<string, unknown>), ...data });
    const row = await def.delegate.update({ where: { id: existing.id }, data, include });
    res.json({ data: def.toDto(row) });
  });

  /* ---------- inline edit: only the listed scalar fields, only those sent ---------- */
  if (def.inlineFields?.length) {
    const inlineSchema = def.schema.pick(Object.fromEntries(def.inlineFields.map((k) => [k, true as const]))).partial().strict();
    router.patch('/:id', async (req, res) => {
      const existing = await findAlive(req.params.id);
      const sent = parseBody(inlineSchema, req.body);
      const data = Object.fromEntries(Object.entries(sent).filter(([k]) => k in (req.body ?? {})));
      if (!Object.keys(data).length) throw new HttpError(400, `Send one of: ${def.inlineFields!.join(', ')}`, 'VALIDATION');
      // No cross-record checks: inline fields are plain values, and the row's other fields are not touched.
      const row = await def.delegate.update({ where: { id: existing.id }, data, include });
      res.json({ data: def.toDto(row) });
    });
  }

  /* ---------- delete ---------- */
  router.get('/:id/delete-check', async (req, res) => {
    const row = await findAlive(req.params.id);
    const blockers = await blockersOf(row);
    const impact = !blockers.length && def.impact ? await def.impact(row) : null;
    res.json({ data: { label: def.describe(row), blockers, impact } });
  });

  router.delete('/:id', async (req, res) => {
    const row = await findAlive(req.params.id);
    const blockers = await blockersOf(row);
    if (blockers.length) {
      throw new HttpError(409, `Can't delete ${def.describe(row)}: it is still in use`, 'IN_USE', undefined, { blockers });
    }
    const at = new Date();
    if (def.softDelete) await def.softDelete(row, at);
    else await def.delegate.update({ where: { id: row.id }, data: { deletedAt: at } });
    res.json({ data: { id: row.id, deletedAt: at } });
  });

  router.post('/:id/restore', async (req, res) => {
    const id = parseId(req.params.id);
    const row: Row | null = await def.delegate.findFirst({ where: { id, NOT: { deletedAt: null } }, include });
    if (!row) throw new HttpError(404, `${Single} is not deleted, or does not exist`, 'NOT_FOUND');
    const errors = def.validate ? await def.validate(row as unknown as Record<string, unknown>) : {};
    const first = Object.values(errors)[0];
    if (first) throw new HttpError(409, `Can't restore ${def.describe(row)}: ${first}`, 'CONFLICT');
    if (def.restore) await def.restore(row);
    else await def.delegate.update({ where: { id }, data: { deletedAt: null } });
    res.json({ data: def.toDto(await def.delegate.findFirst({ where: { id }, include })) });
  });

  return router;
}
