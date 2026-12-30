-- Varios horarios: cada uno con sus dias, su tolerancia y sus cambios en el tiempo
create table horario (id serial primary key, nombre text not null, creado_en timestamptz not null default now());
create unique index horario_nombre on horario (lower(nombre));
insert into horario(nombre) values ('General');
alter table regla add column horario_id integer not null default 1 references horario(id) on delete cascade;
alter table regla alter column horario_id drop default;
alter table regla add column dias text not null default '12345' check (dias ~ '^[0-6]{1,7}$');
alter table regla alter column t_ingreso drop not null, alter column t_salida drop not null;
alter table regla drop constraint regla_desde_key;
alter table regla add unique (horario_id, desde), add check ((t_ingreso is null) = (t_salida is null));
-- Que horario tiene cada persona y desde cuando. Sin filas: General
create table asignacion (persona_id integer not null references persona(id) on delete cascade, desde date not null, horario_id integer not null references horario(id), primary key (persona_id, desde));
