-- Fase 0 · Keep-alive.
-- GitHub Actions llama a ping() una vez al día para que el plan Free de
-- Supabase no pause el proyecto por inactividad.
-- No lee ninguna tabla, así que se puede llamar sin sesión sin exponer datos.

create function public.ping()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select now();
$$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
