-- Regimen laboral, cargo y limpieza de nombres ilegibles que venian del huellero
alter table persona add column regimen text not null default 'SIN DEFINIR'
  check (regimen in ('D.L. 276','D.L. 728','D.L. 1057','LEY 29944','OTRO','SIN DEFINIR'));
alter table persona add column cargo text not null default '';
update persona set regimen = 'D.L. 1057' where condicion = 'CAS';
alter table persona drop column condicion;
update persona p set nombre = 'Sin nombre (código ' || coalesce((select min(codigo) from codigo k where k.persona_id = p.id), p.id::text) || ')'
where nombre !~ '^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ .,''-]{2,}$' and nombre !~ '^Sin nombre';
