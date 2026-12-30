// Prepara la base de datos, el archivo .env y el primer administrador. Se puede ejecutar varias veces.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawnSync } = require('child_process');
const bcrypt = require('bcryptjs');
const { RAIZ, ENV, preguntar, conectar, entrar, aplicar, explicar } = require('./esquema');

(async () => {
  if (+process.versions.node.split('.')[0] < 22) throw new Error('se necesita Node.js 22 o superior (tienes ' + process.version + '). Descárgalo de https://nodejs.org');
  if (fs.existsSync(ENV)) process.loadEnvFile(ENV);
  // Pantallas de versiones anteriores que ya no existen
  for (const d of ['mes', 'personal', 'usuarios', 'auditoria', 'horario', 'huellero']) for (const b of ['backend/public', 'frontend/app']) fs.rmSync(path.join(RAIZ, b, d), { recursive: true, force: true });
  for (const d of ['marcaciones', 'permisos', 'persona', 'page.tsx', 'ui.tsx']) fs.rmSync(path.join(RAIZ, 'frontend/app', d), { recursive: true, force: true });
  console.log('\n=== Sistema de Asistencia - UGEL Chincha ===\n\nLas contraseñas no se ven mientras las escribes.\n');
  let host, port, user = 'postgres';
  if (process.env.DATABASE_URL) { const u = new URL(process.env.DATABASE_URL); host = u.hostname; port = +(u.port || 5432); console.log('Actualizando la instalación existente. Tus datos se conservan.\n'); }
  else {
    host = await preguntar('Servidor PostgreSQL', { def: 'localhost' }); port = +(await preguntar('Puerto', { def: '5432' }));
    user = await preguntar('Usuario administrador de PostgreSQL', { def: 'postgres' });
  }
  let { base, c } = await entrar(host, port, user);
  if (!(await c.query("select 1 from pg_database where datname='asistencia'")).rowCount) { await c.query("create database asistencia encoding 'UTF8' template template0"); console.log('Base de datos creada.'); }
  let clave = null;
  if (!process.env.DATABASE_URL) {
    clave = crypto.randomBytes(24).toString('hex');
    const existe = (await c.query("select 1 from pg_roles where rolname='asistencia_app'")).rowCount;
    await c.query(`${existe ? 'alter' : 'create'} role asistencia_app login password '${clave}'`);
  }
  await c.end();

  c = await conectar({ ...base, database: 'asistencia' });
  await aplicar(c);

  if (clave) {
    const ip = await preguntar('IP del huellero', { def: '192.168.1.201' });
    const py = process.platform === 'win32' ? 'py' : 'python3';
    fs.writeFileSync(ENV, `# Contiene claves: no lo compartas ni lo subas a GitHub
DATABASE_URL=postgresql://asistencia_app:${clave}@${host}:${port}/asistencia
JWT_SECRETO=${crypto.randomBytes(48).toString('hex')}

# 127.0.0.1 = solo esta PC. En el servidor: 0.0.0.0 para abrirlo a la red
HOST=127.0.0.1
PUERTO=3200
HTTPS=no
DETRAS_DE_PROXY=no

HUELLERO_IP=${ip}
HUELLERO_PUERTO=4370
HUELLERO_CLAVE=0
HUELLERO_NOMBRE=PRINCIPAL
# Horas de lectura automatica, fuera de las horas de marcacion
SYNC_HORAS=09:30,15:30,19:00
PYTHON=${py}
`, { mode: 0o600 });
    console.log('Archivo .env creado.'); process.env.PYTHON = py;
  }
  const pedirClave = async () => {
    for (;;) {
      const a = await preguntar('  Contraseña (mínimo 10, con letras y números)', { oculto: true });
      if (a.length < 10 || Buffer.byteLength(a) > 72 || !/[a-zA-Z]/.test(a) || !/\d/.test(a)) { console.log('  No cumple los requisitos.'); if (!process.stdin.isTTY) process.exit(1); continue; }
      if (a === await preguntar('  Repítela', { oculto: true })) return bcrypt.hash(a, 12);
      console.log('  No coinciden.');
    }
  };
  for (const [usuario, nombre, rol, nota] of [['informatica', 'Área de Informática', 'ADMIN', 'administra todo'], ['personal', 'Oficina de Personal', 'PERSONAL', 'solo consulta; cambiará la contraseña al ingresar']]) {
    if ((await c.query('select 1 from usuario where rol=$1 and activo', [rol])).rowCount) continue;
    console.log(`\nAcceso «${usuario}» - ${nombre} (${nota})`);
    await c.query('insert into usuario(usuario,nombre,clave_hash,rol,debe_cambiar) values ($1,$2,$3,$4,$5)', [usuario, nombre, await pedirClave(), rol, rol !== 'ADMIN']);
  }
  await c.end();
  const r = spawnSync(process.env.PYTHON || 'python3', ['-c', 'import zk'], { windowsHide: true });
  if (r.status !== 0) console.log('\nATENCION: falta la libreria del huellero. Ejecuta: py -m pip install pyzk==0.9');
  console.log('\nListo. Abre iniciar.bat\n');
})().catch(e => {
  console.error('\nNo se pudo completar:', explicar(e));
  process.exit(1);
});
