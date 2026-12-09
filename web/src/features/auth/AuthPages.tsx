/** Sign-in and registration: a split screen with the sidebar's dark brand panel on the left and the form on the right. */
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Eye, EyeOff, Gauge, Scale, ShieldCheck, Users } from 'lucide-react';
import clsx from 'clsx';
import { ApiError, errorMessage } from '@/lib/api';
import { Spinner } from '@/components/ui';
import { useLogin, useRegister, useRegisterFactories } from './auth-api';
// AI-generated sewing-line scene with a flow-planning overlay, already in the brand colours.
import authPanelPhoto from '@/assets/auth-panel.jpg';

type Errors = Record<string, string>;

/* ---------- layout ---------- */

const FEATURES = [
  { icon: Scale, title: 'Balance lines faster', body: 'Operation bulletins, SMVs and machine types in one place.' },
  { icon: Users, title: 'Know your operators', body: 'Skill matrix with levels for every machine and operation.' },
  { icon: Gauge, title: 'Plan with confidence', body: 'Spot bottlenecks before they reach the line.' },
];

function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · LineIQ`;
  }, [title]);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Below lg the panel becomes a banner above the form: brand and headline only. */}
      <aside className="relative flex min-h-[15rem] flex-col justify-between gap-8 overflow-hidden bg-slate-950 px-6 pb-12 pt-6 sm:min-h-[18rem] sm:px-8 lg:w-1/2 lg:p-10">
        <img src={authPanelPhoto} alt="" aria-hidden className="ken-burns pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-center" />
        {/* Darkens the left side and the bottom edge so the headline, feature list and footer stay readable. */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/55 to-transparent" aria-hidden />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-slate-950/90 to-transparent" aria-hidden />
        <div className="float-slow pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-brand-600/30 blur-3xl" aria-hidden />

        <Brand />

        <div className="rise-in relative">
          <h2 className="text-2xl font-semibold leading-tight tracking-tight text-white sm:text-3xl">
            Smarter line balancing
            <br />
            <span className="bg-gradient-to-r from-brand-300 to-violet-300 bg-clip-text text-transparent">for every sewing line.</span>
          </h2>
          <ul className="stagger mt-8 hidden space-y-5 lg:block">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/5 text-brand-300 ring-1 ring-white/10 transition-all duration-300 hover:scale-110 hover:bg-brand-500/20">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <div className="text-sm font-medium text-white">{title}</div>
                  <div className="text-sm text-slate-400">{body}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative hidden items-center gap-2 text-xs text-slate-500 lg:flex">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
          Sessions are private to this browser and end after 12 hours.
        </div>
      </aside>

      {/* On small screens the form sheet overlaps the banner's bottom edge with rounded corners. */}
      <main className="relative -mt-6 flex flex-1 flex-col items-center rounded-t-3xl bg-slate-50 px-4 py-8 sm:px-8 sm:py-10 lg:mt-0 lg:w-1/2 lg:justify-center lg:rounded-none">
        <div className="fade-in w-full max-w-sm">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
          <div className="card scale-in mt-6 p-6">{children}</div>
          <p className="mt-6 text-center text-sm text-slate-500">{footer}</p>
        </div>
      </main>
    </div>
  );
}

function Brand({ dark = true }: { dark?: boolean }) {
  return (
    <div className="relative flex items-center gap-2.5">
      <div className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-500 text-white shadow-lg shadow-brand-600/30 transition-transform duration-300 hover:rotate-6 hover:scale-110">
        <Scale className="h-4 w-4" aria-hidden />
      </div>
      <div>
        <div className={clsx('text-sm font-semibold', dark ? 'text-white' : 'text-slate-900')}>LineIQ</div>
        <div className="text-[10px] uppercase tracking-wider text-slate-500">Line balancing</div>
      </div>
    </div>
  );
}

/* ---------- form pieces ---------- */

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div key={message} className="shake mb-4 flex gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700 ring-1 ring-rose-100" role="alert">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {message}
    </div>
  );
}

interface FieldProps {
  name: string;
  label: string;
  error?: string;
  hint?: string;
  children: (props: { id: string; name: string; 'aria-invalid'?: true; 'aria-describedby'?: string; className: string }) => ReactNode;
}

function Field({ name, label, error, hint, children }: FieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {children({
        id,
        name,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error || hint ? noteId : undefined,
        className: clsx('input', error && 'input-error'),
      })}
      {error ? (
        <p id={noteId} className="mt-1 text-xs text-rose-600">{error}</p>
      ) : hint ? (
        <p id={noteId} className="mt-1 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

function PasswordInput({ value, onChange, autoComplete, ...props }: { value: string; onChange: (v: string) => void; autoComplete: string } & Record<string, unknown>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} className={clsx(props.className as string, 'pr-10')} />
      <button
        type="button"
        className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-slate-400 hover:text-slate-600 focus:outline-none focus-visible:text-brand-600"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button type="submit" className="btn-primary group w-full py-2.5" disabled={busy}>
      {busy ? <Spinner className="border-white/40 border-t-white" /> : null}
      {children}
      {!busy && <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden />}
    </button>
  );
}

/** Splits an API error into per-field messages and a banner message. */
function splitError(err: unknown, fieldNames: string[]): { fields: Errors; banner: string | null } {
  if (err instanceof ApiError && Object.keys(err.fields).length) {
    const fields = Object.fromEntries(Object.entries(err.fields).filter(([k]) => fieldNames.includes(k)));
    const rest = Object.entries(err.fields).filter(([k]) => !fieldNames.includes(k)).map(([, m]) => m);
    return { fields, banner: rest.length ? rest.join('. ') : Object.keys(fields).length ? null : err.message };
  }
  return { fields: {}, banner: errorMessage(err) };
}

function focusFirst(form: HTMLFormElement, errors: Errors) {
  const first = Object.keys(errors)[0];
  if (first) form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
}

/* ---------- sign in ---------- */

export function LoginPage() {
  const login = useLogin();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [banner, setBanner] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const found: Errors = {};
    if (!email.trim()) found.email = 'Enter your email';
    if (!password) found.password = 'Enter your password';
    setErrors(found);
    setBanner(null);
    if (Object.keys(found).length) return focusFirst(form, found);

    try {
      await login.mutateAsync({ email: email.trim(), password });
      // GuestOnly redirects to `from` once the user is cached.
    } catch (err) {
      const { fields, banner } = splitError(err, ['email', 'password']);
      setErrors(fields);
      setBanner(banner);
      setPassword('');
      focusFirst(form, Object.keys(fields).length ? fields : { password: '' });
    }
  }

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back. Sign in to continue to LineIQ."
      footer={
        <>
          New to LineIQ?{' '}
          <Link to="/register" state={{ from }} className="font-medium text-brand-600 hover:text-brand-700">
            Create an account
          </Link>
        </>
      }
    >
      <FormError message={banner} />
      <form className="space-y-4" onSubmit={submit} noValidate>
        <Field name="email" label="Email" error={errors.email}>
          {(p) => (
            <input {...p} type="email" inputMode="email" autoComplete="email" autoFocus autoCapitalize="none" spellCheck={false} maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
          )}
        </Field>
        <Field name="password" label="Password" error={errors.password}>
          {(p) => <PasswordInput {...p} autoComplete="current-password" value={password} onChange={setPassword} />}
        </Field>
        <SubmitButton busy={login.isPending}>Sign in</SubmitButton>
      </form>
    </AuthLayout>
  );
}

/* ---------- register ---------- */

const USERNAME_RE = /^[a-z0-9._-]+$/i;
// The server does the full check; this catches typos like a missing '@' or domain.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function RegisterPage() {
  const register = useRegister();
  const factories = useRegisterFactories();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [values, setValues] = useState({ username: '', email: '', factoryId: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [banner, setBanner] = useState<string | null>(null);

  const set = (k: keyof typeof values) => (v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    if (errors[k]) setErrors(({ [k]: _, ...rest }) => rest);
  };

  function validate(): Errors {
    const e: Errors = {};
    const u = values.username.trim();
    if (!u) e.username = 'Enter a username';
    else if (u.length < 3) e.username = 'Use at least 3 characters';
    else if (u.length > 40) e.username = 'Use at most 40 characters';
    else if (!USERNAME_RE.test(u)) e.username = 'Use letters, numbers, dots, dashes or underscores';
    const m = values.email.trim();
    if (!m) e.email = 'Enter your email';
    else if (m.length > 254 || !EMAIL_RE.test(m)) e.email = 'Enter a valid email address';
    if (!values.password) e.password = 'Enter a password';
    else if (values.password.length < 8) e.password = 'Use at least 8 characters';
    else if (new TextEncoder().encode(values.password).length > 72) e.password = 'Use at most 72 characters';
    if (!e.password && values.confirm !== values.password) e.confirm = 'The passwords do not match';
    return e;
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const found = validate();
    setErrors(found);
    setBanner(null);
    if (Object.keys(found).length) return focusFirst(form, found);

    try {
      await register.mutateAsync({
        username: values.username.trim(),
        email: values.email.trim(),
        password: values.password,
        factoryId: values.factoryId ? Number(values.factoryId) : undefined,
      });
    } catch (err) {
      const { fields, banner } = splitError(err, ['username', 'email', 'factoryId', 'password']);
      setErrors(fields);
      setBanner(banner);
      focusFirst(form, fields);
    }
  }

  const strength = passwordStrength(values.password);

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Set up a LineIQ account for your factory."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" state={{ from }} className="font-medium text-brand-600 hover:text-brand-700">
            Sign in
          </Link>
        </>
      }
    >
      <FormError message={banner} />
      <form className="space-y-4" onSubmit={submit} noValidate>
        <Field name="username" label="Username" error={errors.username} hint="Shown to others in the app. Letters, numbers, dots, dashes or underscores.">
          {(p) => (
            <input {...p} autoComplete="username" autoFocus autoCapitalize="none" spellCheck={false} maxLength={40} value={values.username} onChange={(e) => set('username')(e.target.value)} />
          )}
        </Field>
        <Field name="email" label="Email" error={errors.email} hint="You sign in with this email.">
          {(p) => (
            <input {...p} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} value={values.email} onChange={(e) => set('email')(e.target.value)} />
          )}
        </Field>
        <Field name="factoryId" label="Factory" error={errors.factoryId} hint={factories.isError ? 'Could not load factories. You can set this later.' : 'Optional. The plant you mostly work in.'}>
          {(p) => (
            <select {...p} value={values.factoryId} onChange={(e) => set('factoryId')(e.target.value)} disabled={factories.isPending}>
              <option value="">{factories.isPending ? 'Loading…' : 'No factory'}</option>
              {factories.data?.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.code} · {f.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div>
          <Field name="password" label="Password" error={errors.password}>
            {(p) => <PasswordInput {...p} autoComplete="new-password" value={values.password} onChange={set('password')} />}
          </Field>
          {!errors.password && (
            <div className="mt-2" aria-live="polite">
              <div className="flex gap-1" aria-hidden>
                {[1, 2, 3, 4].map((i) => (
                  <span key={i} className={clsx('h-1 flex-1 rounded-full transition', i <= strength.score ? strength.bar : 'bg-slate-200')} />
                ))}
              </div>
              <p className="mt-1 text-xs text-slate-500">{values.password ? strength.label : 'At least 8 characters.'}</p>
            </div>
          )}
        </div>
        <Field name="confirm" label="Confirm password" error={errors.confirm}>
          {(p) => <PasswordInput {...p} autoComplete="new-password" value={values.confirm} onChange={set('confirm')} />}
        </Field>
        <SubmitButton busy={register.isPending}>Create account</SubmitButton>
      </form>
    </AuthLayout>
  );
}

function passwordStrength(pw: string) {
  if (pw.length < 8) return { score: pw ? 1 : 0, label: 'Too short: use at least 8 characters.', bar: 'bg-rose-500' };
  let score = 1;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^a-z0-9]/i.test(pw)) score++;
  return [
    { score: 1, label: 'Weak: add length, capitals, numbers or symbols.', bar: 'bg-rose-500' },
    { score: 2, label: 'Fair.', bar: 'bg-amber-500' },
    { score: 3, label: 'Good.', bar: 'bg-brand-500' },
    { score: 4, label: 'Strong.', bar: 'bg-emerald-500' },
  ][score - 1]!;
}
