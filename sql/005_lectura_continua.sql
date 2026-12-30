-- Lectura rapida cada minuto y ritmo real de marcaciones del equipo
alter table sincronizacion add column rapida boolean not null default false, add column por_dia numeric;
