// Partes comunes de preparar.js y vaciar.js
const fs = require('fs'), path = require('path'), readline = require('readline'), { Client } = require('pg');
const RAIZ = path.join(__dirname, '..', '..'), ENV = path.join(RAIZ, '.env');

function preguntar(texto, { def = '', oculto = false } = {}) {
  return new Promise(ok => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
    let mudo = false; const escribir = rl._writeToOutput?.bind(rl);
    if (escribir) rl._writeToOutput = s => { if (!mudo) escribir(s); };
    rl.question(texto + (def ? ` [${def}]` : '') + ': ', r => { rl.close(); if (oculto) console.log(); ok(r.trim() || def); });
    mudo = oculto;
  });
}
const conectar = async o => { const c = new Client(o); await c.connect(); return c; };
async function entrar(host, port, user) {
  for (let intento = 1; ; intento++) {
    const password = await preguntar(`Contraseña de «${user}» en PostgreSQL`, { oculto: true });
    if (!password) { if (!process.stdin.isTTY || intento > 9) throw new Error('no se escribió la contraseña'); console.log('No llegó ninguna contraseña. Escríbela y presiona Enter.\n'); continue; }
    const base = { host, port, user, password };
    try { return { base, c: await conectar({ ...base, database: 'postgres' }) }; }
    catch (e) { if (e.code !== '28P01' || intento > 4) throw e; console.log('Esa contraseña no es correcta. Inténtalo otra vez.\n'); }
  }
}
async function aplicar(c) {
  await c.query('create table if not exists migracion (nombre text primary key, en timestamptz default now())');
  for (const f of fs.readdirSync(path.join(RAIZ, 'sql')).filter(f => f.endsWith('.sql')).sort()) {
    if ((await c.query('select 1 from migracion where nombre=$1', [f])).rowCount) continue;
    await c.query('begin');
    await c.query(fs.readFileSync(path.join(RAIZ, 'sql', f), 'utf8'));
    await c.query('insert into migracion(nombre) values ($1)', [f]);
    await c.query('commit'); console.log('Aplicado:', f);
  }
  // El sistema no es dueño de las tablas: ni con su propia clave puede cambiar o borrar marcaciones
  await c.query(`revoke all on all tables in schema public from asistencia_app; revoke connect on database asistencia from public;
    grant connect on database asistencia to asistencia_app; grant usage on schema public to asistencia_app;
    grant usage on all sequences in schema public to asistencia_app; grant select, insert, update on all tables in schema public to asistencia_app;
    grant delete on horario, regla, asignacion, feriado, codigo, persona, huellero_usuario, marca_anulada, marca_editada, justificacion, codigo_excluido, clave_personal to asistencia_app; revoke update on marcacion, auditoria from asistencia_app; revoke insert, update on migracion from asistencia_app;`);
}
const explicar = e => e.code === '28P01' ? 'la contraseña de PostgreSQL no es correcta' : e.code === 'ECONNREFUSED' ? 'PostgreSQL no está encendido o el puerto es otro' : e.message;
module.exports = { RAIZ, ENV, preguntar, conectar, entrar, aplicar, explicar };
