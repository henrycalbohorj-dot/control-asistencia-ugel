-- Eliminada: no aparece en pantallas, reportes ni calculos. La fila queda oculta para que la siguiente sincronizacion no la vuelva a traer del huellero
alter table marca_anulada add column eliminada boolean not null default false;
