-- Solo dos accesos: INFORMATICA (administra) y PERSONAL (solo consulta)
update usuario set activo = false where rol = 'ADMIN' and id <> coalesce(
  (select id from usuario where usuario = 'informatica' and rol = 'ADMIN'), (select min(id) from usuario where rol = 'ADMIN' and activo));
update usuario set activo = false where rol = 'PERSONAL' and id <> coalesce(
  (select id from usuario where usuario = 'personal' and rol = 'PERSONAL'), (select min(id) from usuario where rol = 'PERSONAL' and activo));
update usuario set usuario = usuario || '.anterior' || id where not activo and usuario in ('informatica', 'personal');
update usuario set usuario = 'informatica', nombre = 'Área de Informática', puede_justificar = true, sesion = sesion + 1 where rol = 'ADMIN' and activo;
update usuario set usuario = 'personal', nombre = 'Oficina de Personal', puede_justificar = false, sesion = sesion + 1 where rol = 'PERSONAL' and activo;
alter table usuario drop column puede_justificar;
create unique index un_acceso_por_rol on usuario(rol) where activo;

-- Tres regimenes
alter table persona drop constraint persona_regimen_check;
update persona set regimen = 'SIN ASIGNAR' where regimen not in ('D.L. 276','D.L. 728','D.L. 1057');
alter table persona alter column regimen set default 'SIN ASIGNAR',
  add constraint persona_regimen_check check (regimen in ('D.L. 276','D.L. 728','D.L. 1057','SIN ASIGNAR'));
alter table persona add column metodo text not null default 'HUELLA' check (metodo in ('HUELLA','DNI','CODIGO'));

-- Usuarios que existen en el equipo segun la ultima lectura (sin claves ni huellas)
create table huellero_usuario (codigo text primary key, uid integer not null, con_clave boolean not null default false, visto_en timestamptz not null default now());

-- Correcciones con sustento: la marca original nunca se toca
create table marca_manual (marcacion_id bigint primary key references marcacion(id), sustento text not null, usuario text not null, en timestamptz not null default now());
create table marca_anulada (marcacion_id bigint primary key references marcacion(id), motivo text not null, usuario text not null, en timestamptz not null default now());
create view marca_valida as select m.* from marcacion m where not exists (select 1 from marca_anulada a where a.marcacion_id = m.id);
