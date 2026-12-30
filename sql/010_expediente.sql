-- Numero de tramite interno y de expediente de cada permiso o justificacion. Los registros anteriores quedan vacios y se completan con Editar
alter table justificacion add column tramite text not null default '', add column expediente text not null default '';
