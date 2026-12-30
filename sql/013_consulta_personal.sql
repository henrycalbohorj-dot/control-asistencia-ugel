-- Enlace para que cada trabajador vea su propia asistencia: con su DNI, con DNI y fecha de nacimiento, o apagado
alter table ajuste add column consulta text not null default 'DNI' check (consulta in ('DNI','DNI_NACIMIENTO','APAGADO'));
-- Cuando se cambia desde que fecha traer marcas, la siguiente lectura vuelve a mirar todo ese periodo
alter table ajuste add column cambiado_en timestamptz;
