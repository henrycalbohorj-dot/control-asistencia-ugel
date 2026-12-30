-- La clave para marcar se guarda cifrada para que Informática pueda consultarla. La llave está en el .env, no en la base ni en sus respaldos
alter table huellero_usuario add column clave_cifrada text;
