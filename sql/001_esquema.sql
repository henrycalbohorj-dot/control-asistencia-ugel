-- Sistema de Asistencia - Equipo de Informatica UGEL Chincha
create table usuario (
  id serial primary key,
  usuario text not null unique check (usuario = lower(usuario)),
  nombre text not null,
  clave_hash text not null,
  rol text not null check (rol in ('ADMIN','PERSONAL')),
  puede_justificar boolean not null default false,
  activo boolean not null default true,
  debe_cambiar boolean not null default true,
  sesion integer not null default 1,
  creado_en timestamptz not null default now()
);

create table persona (
  id serial primary key,
  nombre text not null,
  dni varchar(8) unique check (dni ~ '^[0-9]{8}$'),
  condicion text not null default 'SIN DEFINIR' check (condicion in ('NOMBRADO','CAS','OTRO','SIN DEFINIR')),
  area text not null default '',
  controla boolean not null default true,   -- false: se guardan sus marcas pero no se le calculan tardanzas ni faltas
  activo boolean not null default true,
  fecha_inicio date not null,
  fecha_cese date
);

-- Una persona puede tener varios codigos en el huellero (DNI, codigo corto, etc.)
create table codigo (
  codigo text primary key,
  persona_id integer not null references persona(id)
);
create index on codigo(persona_id);

-- Marcaciones originales: solo se agregan, nunca se cambian ni se borran
create table marcacion (
  id bigserial primary key,
  equipo text not null,
  codigo text not null,
  fecha_hora timestamp not null,
  metodo smallint not null,
  tipo smallint not null,
  leida_en timestamptz not null default now(),
  unique (equipo, codigo, fecha_hora, metodo, tipo)
);
create index on marcacion(fecha_hora);
create index on marcacion(codigo, fecha_hora);

create table regla (
  id serial primary key,
  desde date not null unique,
  m_ingreso time not null, m_salida time not null,
  t_ingreso time not null, t_salida time not null,
  tolerancia_mes integer not null check (tolerancia_mes between 0 and 600),
  check (m_ingreso < m_salida and m_salida < t_ingreso and t_ingreso < t_salida)
);
insert into regla(desde, m_ingreso, m_salida, t_ingreso, t_salida, tolerancia_mes)
values ('2024-12-01', '08:00', '13:00', '14:30', '17:30', 10);

create table feriado (fecha date primary key, nombre text not null);
insert into feriado
select make_date(a, m, d), n
from generate_series(2024, 2027) a,
 (values (1,1,'Año Nuevo'),(5,1,'Día del Trabajo'),(6,7,'Batalla de Arica'),(6,29,'San Pedro y San Pablo'),
  (7,23,'Día de la Fuerza Aérea'),(7,28,'Fiestas Patrias'),(7,29,'Fiestas Patrias'),(8,6,'Batalla de Junín'),
  (8,30,'Santa Rosa de Lima'),(10,8,'Combate de Angamos'),(11,1,'Todos los Santos'),
  (12,8,'Inmaculada Concepción'),(12,9,'Batalla de Ayacucho'),(12,25,'Navidad')) f(m,d,n);
insert into feriado values
 ('2025-04-17','Jueves Santo'),('2025-04-18','Viernes Santo'),
 ('2026-04-02','Jueves Santo'),('2026-04-03','Viernes Santo'),
 ('2027-03-25','Jueves Santo'),('2027-03-26','Viernes Santo');

create table justificacion (
  id serial primary key,
  persona_id integer not null references persona(id),
  desde date not null, hasta date not null,
  jornada text not null check (jornada in ('DIA','MANANA','TARDE')),
  tipo text not null,
  sustento text not null,
  creado_por integer not null references usuario(id),
  creado_en timestamptz not null default now(),
  anulado_por integer references usuario(id),
  anulado_en timestamptz,
  motivo_anulacion text,
  check (hasta >= desde and hasta - desde <= 366)
);
create index on justificacion(persona_id, desde, hasta);

create table sincronizacion (
  id serial primary key,
  inicio timestamptz not null default now(),
  fin timestamptz,
  origen text not null,
  estado text not null default 'EN CURSO' check (estado in ('EN CURSO','OK','ERROR')),
  hora_equipo timestamp,
  desfase_seg integer,
  reportadas integer, leidas integer, nuevas integer, capacidad integer,
  mensaje text
);

create table auditoria (
  id bigserial primary key,
  en timestamptz not null default now(),
  usuario text not null,
  accion text not null,
  detalle jsonb not null default '{}',
  ip text
);

create function solo_agregar() returns trigger language plpgsql as $$
begin
  raise exception 'La tabla % es inalterable: solo se permite agregar registros', tg_table_name;
end $$;
create trigger inalterable before update or delete or truncate on marcacion for each statement execute function solo_agregar();
create trigger inalterable before update or delete or truncate on auditoria for each statement execute function solo_agregar();
