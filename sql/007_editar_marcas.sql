-- Informatica puede corregir la hora o el tipo de una marca. La original del huellero se conserva siempre.
-- EM entrada manana, SM salida manana, ET entrada tarde, ST salida tarde. En jornada corrida: EM entrada y SM salida
create table marca_editada (marcacion_id bigint primary key references marcacion(id), fecha_hora timestamp not null, sentido text check (sentido in ('EM','SM','ET','ST')), motivo text not null, usuario text not null, en timestamptz not null default now());
alter table marca_manual add column sentido text check (sentido in ('EM','SM','ET','ST'));
create or replace view marca_valida as
  select m.id, m.equipo, m.codigo, coalesce(e.fecha_hora, m.fecha_hora) as fecha_hora, m.metodo, m.tipo, m.leida_en,
    case when e.marcacion_id is not null then e.sentido else mm.sentido end as sentido
  from marcacion m left join marca_editada e on e.marcacion_id = m.id left join marca_manual mm on mm.marcacion_id = m.id
  where not exists (select 1 from marca_anulada a where a.marcacion_id = m.id);
