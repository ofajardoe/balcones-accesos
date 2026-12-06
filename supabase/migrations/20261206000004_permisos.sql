-- Fase 0 · Permisos de tabla para el rol authenticated.
-- Los proyectos nuevos de Supabase no otorgan permisos automáticos sobre las
-- tablas creadas por SQL. Sin estos GRANT, RLS ni siquiera llega a evaluarse
-- y la app recibe "permission denied". Se otorga solo lo que cada política usa;
-- RLS sigue decidiendo qué filas puede tocar cada perfil.
-- anon sigue sin ningún permiso.

-- Lectura: todas las tablas.
grant select on all tables in schema public to authenticated;

-- Configuración (solo admin_sistema por RLS).
grant insert, update, delete on
  public.perfiles, public.lectores, public.controladoras, public.puertas,
  public.autoridades, public.autoridad_puertas
to authenticated;

-- Datos del edificio (ambos perfiles por RLS; borrar solo donde hay política).
grant insert, update on
  public.apartamentos, public.personas, public.credenciales,
  public.persona_autoridad, public.estado_lector, public.estado_controladora
to authenticated;
grant delete on
  public.apartamentos, public.credenciales, public.persona_autoridad,
  public.estado_lector, public.estado_controladora
to authenticated;

-- Eventos: se agregan y solo admin_sistema borra. Bitácora: solo agregar.
grant insert, delete on public.eventos to authenticated;
grant insert on public.operaciones to authenticated;

-- service_role (scripts de importación desde el servidor de desarrollo;
-- nunca en la app ni en el repositorio). Salta RLS por diseño de Supabase.
grant all on all tables in schema public to service_role;
grant usage on all sequences in schema public to service_role;
