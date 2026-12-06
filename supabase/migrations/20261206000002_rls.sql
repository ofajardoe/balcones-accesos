-- Fase 0 · Seguridad por fila (RLS) y permisos por perfil.
--
-- Reglas:
--   * Sin sesión no se lee nada (anon no tiene ninguna política ni permiso).
--   * Cualquier perfil (admin_sistema o admin_edificio) puede leer todo.
--   * Ambos perfiles crean apartamentos, personas, credenciales y estados.
--   * Solo admin_sistema: dar de baja personas, configurar lectores,
--     controladoras, puertas y autoridades, y crear perfiles.
--   * La bitácora (operaciones) solo admite agregar filas, nunca cambiarlas.
--   * Las personas no se borran: se marcan como retiradas para conservar historial.

-- Las funciones auxiliares van en un esquema que la API de Supabase no publica.
create schema if not exists privado;
revoke all on schema privado from public;
grant usage on schema privado to authenticated;

create function privado.rol_actual()
returns public.rol_app
language sql
stable
security definer
set search_path = ''
as $$
  select rol from public.perfiles where id = auth.uid();
$$;

create function privado.es_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select privado.rol_actual() is not null;
$$;

create function privado.es_admin_sistema()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(privado.rol_actual() = 'admin_sistema', false);
$$;

revoke all on all functions in schema privado from public;
grant execute on all functions in schema privado to authenticated;

-- Defensa extra: anon no tiene permisos sobre ninguna tabla.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- RLS activado en todas las tablas.
alter table public.perfiles            enable row level security;
alter table public.apartamentos        enable row level security;
alter table public.personas            enable row level security;
alter table public.credenciales        enable row level security;
alter table public.lectores            enable row level security;
alter table public.controladoras       enable row level security;
alter table public.puertas             enable row level security;
alter table public.autoridades         enable row level security;
alter table public.autoridad_puertas   enable row level security;
alter table public.persona_autoridad   enable row level security;
alter table public.estado_lector       enable row level security;
alter table public.estado_controladora enable row level security;
alter table public.operaciones         enable row level security;
alter table public.eventos             enable row level security;

-- Lectura: cualquier perfil de la app, en todas las tablas.
do $$
declare t text;
begin
  foreach t in array array[
    'perfiles', 'apartamentos', 'personas', 'credenciales', 'lectores',
    'controladoras', 'puertas', 'autoridades', 'autoridad_puertas',
    'persona_autoridad', 'estado_lector', 'estado_controladora',
    'operaciones', 'eventos'
  ] loop
    execute format(
      'create policy "leer: cualquier perfil" on public.%I
         for select to authenticated using (privado.es_admin())', t);
  end loop;
end $$;

-- Configuración: solo admin_sistema agrega, cambia o borra.
do $$
declare t text;
begin
  foreach t in array array[
    'perfiles', 'lectores', 'controladoras', 'puertas',
    'autoridades', 'autoridad_puertas'
  ] loop
    execute format(
      'create policy "escribir: admin_sistema" on public.%I
         for all to authenticated
         using (privado.es_admin_sistema())
         with check (privado.es_admin_sistema())', t);
  end loop;
end $$;

-- Datos del edificio: ambos perfiles agregan y cambian.
do $$
declare t text;
begin
  foreach t in array array[
    'apartamentos', 'personas', 'credenciales', 'persona_autoridad',
    'estado_lector', 'estado_controladora'
  ] loop
    execute format(
      'create policy "agregar: cualquier perfil" on public.%I
         for insert to authenticated with check (privado.es_admin())', t);
    execute format(
      'create policy "cambiar: cualquier perfil" on public.%I
         for update to authenticated
         using (privado.es_admin()) with check (privado.es_admin())', t);
  end loop;
end $$;

-- Borrar filas de datos del edificio: solo admin_sistema.
-- (personas no tiene política de borrar: se retiran, no se borran.)
do $$
declare t text;
begin
  foreach t in array array[
    'apartamentos', 'credenciales', 'estado_lector', 'estado_controladora', 'eventos'
  ] loop
    execute format(
      'create policy "borrar: admin_sistema" on public.%I
         for delete to authenticated using (privado.es_admin_sistema())', t);
  end loop;
end $$;

-- Cambiar la autoridad de una persona exige quitar la anterior: ambos perfiles.
create policy "borrar: cualquier perfil" on public.persona_autoridad
  for delete to authenticated using (privado.es_admin());

-- Eventos: ambos perfiles los suben (descarga en cada visita); no se modifican.
create policy "agregar: cualquier perfil" on public.eventos
  for insert to authenticated with check (privado.es_admin());

-- Bitácora: cada quien agrega solo a su nombre; nadie cambia ni borra.
create policy "agregar: a su nombre" on public.operaciones
  for insert to authenticated
  with check (privado.es_admin() and perfil_id = auth.uid());

-- Baja de personas: solo admin_sistema puede crear o pasar una persona a "retirada".
-- (Decisión de fase 0: el permiso de baja del admin_edificio está por confirmar.)
create function privado.validar_baja_persona()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.estado = 'retirada'
     and (tg_op = 'INSERT' or old.estado is distinct from 'retirada')
     and not privado.es_admin_sistema()
     and auth.uid() is not null  -- el panel/SQL de Supabase (sin sesión) no se bloquea
  then
    raise exception 'Solo el administrador del sistema puede dar de baja personas'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger personas_validar_baja
  before insert or update of estado on public.personas
  for each row execute function privado.validar_baja_persona();
