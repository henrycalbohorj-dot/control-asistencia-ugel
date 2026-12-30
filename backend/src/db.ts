import { Pool, PoolClient, types } from 'pg';
// Fechas y horas como texto: la hora del huellero ya es hora local y no debe convertirse
for (const oid of [1082, 1083, 1114]) types.setTypeParser(oid, v => v);
types.setTypeParser(20, v => Number(v));

export const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c timezone=America/Lima', max: 10 });
pool.on('error', e => console.error('PostgreSQL:', e.message));

export async function q<T = any>(sql: string, p: any[] = []): Promise<T[]> { return (await pool.query(sql, p)).rows; }
export async function tx<T>(f: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try { await c.query('begin'); const r = await f(c); await c.query('commit'); return r; }
  catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}
