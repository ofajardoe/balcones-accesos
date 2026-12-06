-- Fase 0 · Tablas del modelo de datos.
-- El centro del modelo es la persona con su user_id: el mismo número la
-- identifica en los lectores y en las controladoras.
-- Las plantillas de huella NUNCA se guardan aquí (solo viven en los lectores).

create type public.rol_app as enum ('admin_sistema', 'admin_edificio');

-- Mantiene actualizado_en al día en las tablas que lo tienen.
create function public.poner_actualizado_en()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;

-- Usuarios de la app. Los crea el administrador del sistema; no hay registro público.
create table public.perfiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  nombre     text not null,
  rol        public.rol_app not null,
  creado_en  timestamptz not null default now()
);

create table public.apartamentos (
  id         bigint generated always as identity primary key,
  numero     text not null unique,          -- ej. 402
  piso       smallint,
  torre      text,
  creado_en  timestamptz not null default now()
);

create table public.personas (
  id              bigint generated always as identity primary key,
  user_id         integer not null unique check (user_id > 0),  -- ej. 4022
  nombre          text not null,
  codigo          text,                                         -- ej. BAC2002
  apartamento_id  bigint references public.apartamentos (id),
  estado          text not null default 'activa' check (estado in ('activa', 'retirada')),
  fecha_alta      date not null default current_date,
  fecha_retiro    date,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);
create index personas_apartamento_idx on public.personas (apartamento_id);
create trigger personas_actualizado_en
  before update on public.personas
  for each row execute function public.poner_actualizado_en();

-- Lo que la persona tiene registrado. Solo conteos, nunca la plantilla.
create table public.credenciales (
  id              bigint generated always as identity primary key,
  persona_id      bigint not null unique references public.personas (id) on delete cascade,
  tarjeta_em      text,
  huellas         smallint not null default 0 check (huellas between 0 and 2),
  actualizado_en  timestamptz not null default now()
);
create trigger credenciales_actualizado_en
  before update on public.credenciales
  for each row execute function public.poner_actualizado_en();

create table public.lectores (
  id                bigint generated always as identity primary key,
  device_id         smallint not null unique check (device_id between 1 and 255),
  nombre            text not null,
  puerta_fisica     text,
  conteo_usuarios   integer,
  conteo_huellas    integer,
  conteo_tarjetas   integer,
  conteos_leidos_el timestamptz
);

create table public.controladoras (
  id      bigint generated always as identity primary key,
  serie   text not null unique,
  ip      inet,
  puerto  integer check (puerto between 1 and 65535),
  tipo    text
);

create table public.puertas (
  id               bigint generated always as identity primary key,
  controladora_id  bigint not null references public.controladoras (id),
  numero           smallint not null check (numero between 1 and 4),
  nombre_fisico    text,
  uso              text not null default 'sin_uso' check (uso in ('peatonal', 'garaje', 'sin_uso')),
  unique (controladora_id, numero)
);

create table public.autoridades (
  id           bigint generated always as identity primary key,
  nombre       text not null unique,
  descripcion  text
);

create table public.autoridad_puertas (
  autoridad_id  bigint not null references public.autoridades (id) on delete cascade,
  puerta_id     bigint not null references public.puertas (id) on delete cascade,
  horario       text not null default 'siempre',
  primary key (autoridad_id, puerta_id)
);

create table public.persona_autoridad (
  persona_id    bigint not null references public.personas (id) on delete cascade,
  autoridad_id  bigint not null references public.autoridades (id),
  primary key (persona_id, autoridad_id)
);

-- En qué lector está cada persona (para detectar desconfigurados sin adivinar).
create table public.estado_lector (
  persona_id  bigint not null references public.personas (id) on delete cascade,
  lector_id   bigint not null references public.lectores (id) on delete cascade,
  presente    boolean not null,
  leido_el    timestamptz not null default now(),
  primary key (persona_id, lector_id)
);

create table public.estado_controladora (
  persona_id       bigint not null references public.personas (id) on delete cascade,
  controladora_id  bigint not null references public.controladoras (id) on delete cascade,
  presente         boolean not null,
  puertas          smallint[] not null default '{}',
  leido_el         timestamptz not null default now(),
  primary key (persona_id, controladora_id)
);

-- Bitácora de todo lo que hace la app. Solo se agregan filas.
create table public.operaciones (
  id          bigint generated always as identity primary key,
  perfil_id   uuid not null default auth.uid() references public.perfiles (id),
  creado_en   timestamptz not null default now(),
  orden       text not null,                 -- ej. lector.copiar, control.agregar_titular
  aparato     text,
  persona_id  bigint references public.personas (id),
  resultado   text not null check (resultado in ('ok', 'error', 'pendiente')),
  detalle     jsonb
);
create index operaciones_creado_en_idx on public.operaciones (creado_en desc);
create index operaciones_persona_idx on public.operaciones (persona_id);

-- Historial de accesos descargado de las controladoras.
create table public.eventos (
  id               bigint generated always as identity primary key,
  ocurrido_el      timestamptz not null,
  controladora_id  bigint not null references public.controladoras (id),
  puerta           smallint check (puerta between 1 and 4),
  numero_recibido  bigint,
  persona_id       bigint references public.personas (id),
  tipo             text not null,
  descargado_el    timestamptz not null default now(),
  -- Evita duplicados al subir la misma descarga dos veces.
  constraint eventos_sin_duplicados unique nulls not distinct
    (controladora_id, ocurrido_el, puerta, numero_recibido, tipo)
);
create index eventos_ocurrido_el_idx on public.eventos (ocurrido_el desc);
create index eventos_persona_idx on public.eventos (persona_id);
