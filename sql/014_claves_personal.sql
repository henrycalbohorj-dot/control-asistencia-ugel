-- El trabajador entra a ver su asistencia con su DNI y una contraseña que le asigna Informática. Se guarda cifrada: nadie puede leerla
create table clave_personal (
  persona_id integer primary key references persona(id) on delete cascade,
  clave_hash text not null, sesion integer not null default 1,
  asignada_en timestamptz not null default now(), ultimo timestamptz
);
alter table ajuste drop constraint ajuste_consulta_check;
update ajuste set consulta = 'CLAVE' where consulta <> 'APAGADO';
alter table ajuste alter column consulta set default 'CLAVE', add constraint ajuste_consulta_check check (consulta in ('CLAVE','APAGADO'));
