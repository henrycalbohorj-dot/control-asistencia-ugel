// Lo ejecuta instalar_servidor.sh como usuario postgres, por el socket local: no hace falta la contraseña de postgres
const bcrypt = require('bcryptjs'), { preguntar, conectar, aplicar, explicar } = require('./esquema');
const host = '/var/run/postgresql', port = +process.env.PGPUERTO, clave = process.env.CLAVE_APP, desde = process.env.DESDE;
(async () => {
  let c = await conectar({ host, port, user: 'postgres', database: 'postgres' });
  const nueva = !(await c.query("select 1 from pg_database where datname='asistencia'")).rowCount;
  if (nueva) { await c.query("create database asistencia encoding 'UTF8' template template0"); console.log('Base de datos «asistencia» creada, en 0.'); }
  if (clave) {
    if (!/^[0-9a-f]{48}$/.test(clave)) throw new Error('clave interna no válida');
    const existe = (await c.query("select 1 from pg_roles where rolname='asistencia_app'")).rowCount;
    await c.query(`${existe ? 'alter' : 'create'} role asistencia_app login password '${clave}'`);
  }
  await c.end(); c = await conectar({ host, port, user: 'postgres', database: 'asistencia' });
  await aplicar(c);
  if (desde) await c.query('update ajuste set importar_desde=$1::date, solo_registrados=true, cambiado_en=now()', [desde]);
  for (const [usuario, nombre, rol, nota] of [['informatica', 'Área de Informática', 'ADMIN', 'administra todo'], ['personal', 'Oficina de Personal', 'PERSONAL', 'la cambiará al ingresar']]) {
    if ((await c.query('select 1 from usuario where rol=$1 and activo', [rol])).rowCount) continue;
    console.log(`\nAcceso «${usuario}» - ${nombre} (${nota})`);
    for (;;) {
      const a = await preguntar('  Contraseña nueva (mínimo 10, con letras y números)', { oculto: true });
      if (a.length < 10 || Buffer.byteLength(a) > 72 || !/[a-zA-Z]/.test(a) || !/\d/.test(a)) { console.log('  No cumple los requisitos.'); if (!process.stdin.isTTY) process.exit(1); continue; }
      if (a !== await preguntar('  Repítela', { oculto: true })) { console.log('  No coinciden.'); if (!process.stdin.isTTY) process.exit(1); continue; }
      await c.query('insert into usuario(usuario,nombre,clave_hash,rol,debe_cambiar) values ($1,$2,$3,$4,$5)', [usuario, nombre, await bcrypt.hash(a, 12), rol, rol !== 'ADMIN']); break;
    }
  }
  await c.end();
})().catch(e => { console.error('\nNo se pudo completar:', explicar(e)); process.exit(1); });
