-- Regimenes de la UGEL: D.L. 276, LEY 29944 y D.L. 1057. Quien estaba en 728 queda sin asignar para corregirlo
alter table persona drop constraint persona_regimen_check;
update persona set regimen = 'SIN ASIGNAR' where regimen = 'D.L. 728';
alter table persona add constraint persona_regimen_check check (regimen in ('D.L. 276','LEY 29944','D.L. 1057','SIN ASIGNAR'));
-- Codigos de trabajadores eliminados: aunque sigan en el huellero, no se vuelven a crear solos
create table codigo_excluido (codigo text primary key, en timestamptz not null default now());
