-- Respaldo cifrado de la contraseña del enlace, para que Informática pueda recordársela al trabajador. La llave está en el .env, no en la base
alter table clave_personal add column clave_cifrada text;
