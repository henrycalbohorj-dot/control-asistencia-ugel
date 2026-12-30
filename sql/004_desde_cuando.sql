-- Que se trae del huellero: desde cuando y de quienes
create table ajuste (id integer primary key default 1 check (id = 1), importar_desde timestamp, solo_registrados boolean not null default false);
insert into ajuste default values;
alter table codigo add column creado_en timestamptz not null default now();
update codigo set creado_en = '2020-01-01';
