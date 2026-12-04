// admin-users: user management for the Kalavad admin panel. Caller must be signed in AND have role 'admin' in public.profiles.
// Uses the service role only server-side (auto-injected env), never exposed to the browser.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.5';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 1, prepare: false, idle_timeout: 20 });
const ORIGINS = ['https://dippaun.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173'];
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && ORIGINS.includes(o) ? o : ORIGINS[0],
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin',
});
const ROLES = ['admin', 'editor', 'viewer'];

Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: u, error: ue } = await admin.auth.getUser(token);
  if (ue || !u?.user) return json({ error: 'not signed in' }, 401);
  const [me] = await sql`select role, email from public.profiles where id = ${u.user.id}`;
  if (!me || me.role !== 'admin') return json({ error: 'admins only' }, 403);
  const audit = (action: string, id: string, details: unknown) =>
    sql`insert into public.audit_log (actor, actor_email, action, entity, entity_id, details) values (${u.user.id}, ${me.email}, ${action}, 'user', ${id}, ${sql.json(details as any)})`;

  let b: any; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  try {
    if (b.action === 'create') {
      const email = String(b.email || '').trim().toLowerCase(), password = String(b.password || ''), role = ROLES.includes(b.role) ? b.role : 'viewer';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'invalid email' }, 400);
      if (password.length < 8) return json({ error: 'password must be at least 8 characters' }, 400);
      const name = String(b.display_name || email.split('@')[0]).slice(0, 60);
      await sql`insert into private.signup_allowlist (email, role, display_name) values (${email}, ${role}, ${name})
        on conflict (email) do update set role = excluded.role, display_name = excluded.display_name, expires_at = now() + interval '2 minutes'`;
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true,
        app_metadata: { role, created_by: 'admin-panel', display_name: name } });
      if (error) { await sql`delete from private.signup_allowlist where email = ${email}`; return json({ error: error.message }, 400); }
      await audit('user.create', email, { role });
      return json({ ok: true, id: data.user?.id });
    }
    if (b.action === 'reset_password') {
      const password = String(b.password || '');
      if (password.length < 8) return json({ error: 'password must be at least 8 characters' }, 400);
      const { error } = await admin.auth.admin.updateUserById(String(b.user_id), { password });
      if (error) return json({ error: error.message }, 400);
      await audit('user.password', String(b.user_id), {});
      return json({ ok: true });
    }
    if (b.action === 'delete') {
      const id = String(b.user_id);
      if (id === u.user.id) return json({ error: 'you cannot delete yourself' }, 400);
      const [t] = await sql`select role, email from public.profiles where id = ${id}`;
      if (!t) return json({ error: 'not found' }, 404);
      if (t.role === 'admin') { const [c] = await sql`select count(*)::int n from public.profiles where role = 'admin'`; if (c.n <= 1) return json({ error: 'last admin' }, 400); }
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) return json({ error: error.message }, 400);
      await audit('user.delete', t.email, {});
      return json({ ok: true });
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error('admin-users error', (e as Error).message?.slice(0, 200));
    return json({ error: 'failed' }, 500);
  }
});
