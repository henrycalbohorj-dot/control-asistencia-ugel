-- Ultima marca que el propio equipo tiene de cada usuario: permite avisar que ya usa el huellero y no necesita registrar su huella
alter table huellero_usuario add column ultima timestamp, add column metodo smallint;
