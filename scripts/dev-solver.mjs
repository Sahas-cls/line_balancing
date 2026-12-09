// Starts the optimiser (solver/: FastAPI + OR-Tools CP-SAT) from its virtual environment on port 4100.
// With --test it runs the solver's tests (pytest) instead.
// First time:  cd solver && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt   (Windows)
//                                                   .venv/bin/pip install -r requirements.txt       (Linux / macOS)
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', 'solver');
const python = [join(dir, '.venv', 'Scripts', 'python.exe'), join(dir, '.venv', 'bin', 'python')].find(existsSync);
if (!python) {
  console.error('solver/.venv not found. Create it: cd solver && python -m venv .venv, then install requirements.txt (see solver/README.md).');
  process.exit(1);
}
const port = process.env.SOLVER_PORT ?? '4100';
const args = process.argv.includes('--test') ? ['-m', 'pytest', '-q'] : ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', port];
const child = spawn(python, args, { cwd: dir, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
