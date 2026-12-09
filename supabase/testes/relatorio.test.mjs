// Testes do link público do Report do Dia (daily_report_links + get_daily_report)
// num Postgres local (PGlite). Como rodar: cd supabase/testes && npm install && npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const u = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const ENC = u(1), OUTRO_SITE = u(2), OUTRA_EMPRESA = u(3), VISIT = u(4), ADMIN = u(5);
const db = new PGlite();
// Mesmo ajuste do armazem.test.mjs: PGlite não tem pgcrypto e o seed do schema
// referencia o site F_BRICA, que ele não cria.
const loadSchema = () => read('../schema.sql').split(String.fromCharCode(13)).join('')
  .replace('create extension if not exists "pgcrypto";', '')
  .replace(`insert into public.areas (site_key, code, label) values
  ('F_BRICA','ELETRICA'`,
           `insert into public.sites (key, label, company_key) values ('F_BRICA','Fábrica Materiais','SODEXO') on conflict (key) do nothing;
insert into public.areas (site_key, code, label) values
  ('F_BRICA','ELETRICA'`);
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv12';

async function as(claims, sql, params) {
  const c = typeof claims === 'string' ? { sub: claims } : claims;
  await db.exec(`set role authenticated`);
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(c)]);
  try { return await db.query(sql, params); }
  finally { await db.exec(`reset role`); await db.query(`select set_config('request.jwt.claims', '', false)`); }
}
async function asAnon(sql, params) {
  await db.exec(`set role anon`);
  try { return await db.query(sql, params); } finally { await db.exec(`reset role`); }
}
const denies = (fn) => fn().then(() => false, () => true);

test('instala o schema (duas vezes: idempotente) e monta o cenário', async () => {
  await db.exec(read('mock_supabase.sql'));
  await db.exec(loadSchema());
  await db.exec(loadSchema());
  await db.exec(`insert into public.sites (key, label, company_key) values ('S_B','Outro site','SODEXO')`);
  await db.exec(`insert into public.companies (key, label) values ('OUTRA','Outra') on conflict do nothing`);
  const users = [[ENC, 'ENCARREGADO', 'SODEXO', 'MUTUCA'], [OUTRO_SITE, 'ENCARREGADO', 'SODEXO', 'S_B'],
                 [OUTRA_EMPRESA, 'ENCARREGADO', 'OUTRA', null], [ADMIN, 'ADMIN', 'SODEXO', 'MUTUCA']];
  for (const [id, role, company, site] of users) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, id + '@x.com']);
    await db.query(`insert into public.profiles (id, name, email, role, company_key) values ($1,'n',$2,$3,$4)`, [id, id + '@x.com', role, company]);
    if (site) await db.query(`insert into public.profile_sites (profile_id, site_key) values ($1,$2)`, [id, site]);
  }
});

const ins = (who, site = 'MUTUCA', token = TOKEN, by) => as(who,
  `insert into public.daily_report_links (token, site_key, report_date, snapshot${by ? ', created_by' : ''}) values ($1,$2,'2026-12-09','{"x":1}'${by ? ',$3' : ''})`,
  by ? [token, site, by] : [token, site]);

test('encarregado do site cria o link; token curto é recusado', async () => {
  await ins(ENC);
  assert.ok(await denies(() => ins(ENC, 'MUTUCA', 'curto')));
});

test('não cria link em outro site, em nome de outro usuário, nem como visitante/outra empresa', async () => {
  assert.ok(await denies(() => ins(ENC, 'S_B', 'T2' + TOKEN)));
  assert.ok(await denies(() => ins(ENC, 'MUTUCA', 'T3' + TOKEN, ADMIN)));
  assert.ok(await denies(() => ins(OUTRA_EMPRESA, 'MUTUCA', 'T4' + TOKEN)));
  const visit = { sub: VISIT, is_anonymous: true, user_metadata: { company_key: 'SODEXO' } };
  assert.ok(await denies(() => ins(visit, 'MUTUCA', 'T5' + TOKEN)));
  await assert.rejects(() => asAnon(`insert into public.daily_report_links (token, site_key, report_date, snapshot) values ('T6${TOKEN}','MUTUCA','2026-12-09','{}')`));
});

test('anônimo NÃO lê a tabela, mas lê o snapshot pelo token', async () => {
  const direto = await asAnon(`select token from public.daily_report_links`).catch(() => ({ rows: [] }));
  assert.equal(direto.rows.length, 0);
  const r = await asAnon(`select public.get_daily_report($1) as j`, [TOKEN]);
  assert.equal(r.rows[0].j.x, 1);
  assert.ok(r.rows[0].j.expires_at);
  const errado = await asAnon(`select public.get_daily_report('tokeninexistente1234567890') as j`);
  assert.equal(errado.rows[0].j, null);
});

test('link vencido não abre', async () => {
  await db.exec(`update public.daily_report_links set expires_at = now() - interval '1 minute'`);
  const r = await asAnon(`select public.get_daily_report($1) as j`, [TOKEN]);
  assert.equal(r.rows[0].j, null);
  await db.exec(`update public.daily_report_links set expires_at = now() + interval '30 days'`);
});

test('cada um lista só os próprios links; admin do site vê todos; outra empresa nada', async () => {
  assert.equal((await as(ENC, `select 1 from public.daily_report_links`)).rows.length, 1);
  assert.equal((await as(OUTRO_SITE, `select 1 from public.daily_report_links`)).rows.length, 0);
  assert.equal((await as(ADMIN, `select 1 from public.daily_report_links`)).rows.length, 1);
  assert.equal((await as(OUTRA_EMPRESA, `select 1 from public.daily_report_links`)).rows.length, 0);
  assert.ok(await denies(() => as(ENC, `update public.daily_report_links set expires_at = now() + interval '1 year'`).then(r => { if (!r.affectedRows) throw new Error('0 linhas'); })));
});
