// Empieza de cero SIN perder lo anterior: la base actual queda guardada con otro nombre y se crea una nueva.
// Se conservan los dos accesos, el horario y los feriados. No toca el huellero.
const fs = require('fs'), { ENV, preguntar, conectar, entrar, aplicar, explicar } = require('./esquema');
(async () => {
  if (!fs.existsSync(ENV)) throw new Error('primero ejecuta instalar.bat');
  process.loadEnvFile(ENV);
  const u = new URL(process.env.DATABASE_URL), d = new Date(), n = x => String(x).padStart(2, '0');
  const copia = `asistencia_respaldo_${d.getFullYear()}${n(d.getMonth() + 1)}${n(d.getDate())}_${n(d.getHours())}${n(d.getMinutes())}`;
  console.log(`\n=== Empezar de cero ===\n
Quedarán en 0: trabajadores, marcaciones, permisos, lecturas y auditoría.
Se conservan:  los accesos informatica y personal, el horario y los feriados.
Respaldo:      todo lo actual se guarda en la base «${copia}».
El huellero no se toca: ahí siguen los usuarios, las huellas y las marcaciones.\n`);
  if ((await preguntar('Escribe VACIAR para continuar')).toUpperCase() !== 'VACIAR') { console.log('\nNo se cambió nada.\n'); return; }
  const { base, c } = await entrar(u.hostname, +(u.port || 5432), 'postgres');
  if ((await c.query("select 1 from pg_stat_activity where datname='asistencia'")).rowCount) throw new Error('la base está en uso. Cierra la ventana del sistema y también pgAdmin, y vuelve a intentar');
  await c.query(`alter database asistencia rename to ${copia}`);
  let v, nueva;
  try {
    await c.query("create database asistencia encoding 'UTF8' template template0");
    v = await conectar({ ...base, database: copia }); nueva = await conectar({ ...base, database: 'asistencia' });
    await aplicar(v); await aplicar(nueva); await nueva.query('begin');
    await nueva.query('delete from regla; delete from horario; delete from feriado');
    for (const [t, cols] of [['usuario', 'id,usuario,nombre,clave_hash,rol,activo,debe_cambiar,sesion,creado_en'], ['horario', 'id,nombre,creado_en'], ['regla', 'id,horario_id,desde,dias,m_ingreso,m_salida,t_ingreso,t_salida,tolerancia_mes'], ['feriado', 'fecha,nombre']]) {
      const filas = (await v.query(`select coalesce(json_agg(x),'[]')::text as j from (select ${cols} from ${t}${t === 'usuario' ? ' where activo' : ''}) x`)).rows[0].j;
      await nueva.query(`insert into ${t}(${cols}) select ${cols} from json_populate_recordset(null::${t}, $1::json)`, [filas]);
      if (t !== 'feriado') await nueva.query(`select setval(pg_get_serial_sequence('${t}','id'), greatest(1,(select max(id) from ${t})))`);
    }
    await nueva.query("update ajuste set importar_desde = date_trunc('minute', now() at time zone 'America/Lima'), solo_registrados = true");
    await nueva.query("insert into auditoria(usuario, accion, detalle) values ('instalador', 'EMPEZAR DE CERO', $1)", [JSON.stringify({ respaldo: copia })]);
    await nueva.query('commit');
  } catch (e) { // se deja todo como estaba
    await nueva?.end().catch(() => {}); await v?.end().catch(() => {});
    await c.query('drop database if exists asistencia'); await c.query(`alter database ${copia} rename to asistencia`);
    throw new Error(explicar(e) + '. La base quedó como estaba');
  }
  await nueva.end(); await v.end(); await c.end();
  console.log(`\nListo: el sistema está en 0. Lo anterior quedó en «${copia}».\nAbre iniciar.bat\n`);
})().catch(e => { console.error('\nNo se pudo completar:', explicar(e)); process.exit(1); });
