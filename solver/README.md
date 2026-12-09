# LineIQ optimiser

OR-Tools CP-SAT behind a small FastAPI service. Only the LineIQ API calls it (`SOLVER_URL`, default
`http://localhost:4100`). The model is in `app/model.py`; each operator given work is one workstation, as on the
IE workbook's Layout sheet.

## Set up (once)

```sh
cd solver
python -m venv .venv
# Windows
.venv\Scripts\pip install -r requirements.txt
# Linux / macOS
.venv/bin/pip install -r requirements.txt
```

## Run

`npm run dev` at the repo root starts the API, the web app and this service. On its own: `npm run dev:solver`.

## Test

`npm run test:solver` runs `tests/test_workbook.py`, built from the workbook's style 10356563 (11 in-line
operations, 5.2643 SMV, 16 people).

## API

- `GET /health` returns `{ ok, engine }`.
- `POST /solve` takes a problem (see `app/schema.py`): operations, operators with their efficiency on each operation,
  the line's machine counts, the rules and the goal. It returns stations in line order (1 = left, 2 = right, …)
  with each operator's share of each operation.
