-- Datos de DESARROLLO LOCAL (supabase start / supabase db reset).
-- Nunca se ejecuta en el proyecto real: la CLI solo siembra la base local.
-- Todo es de mentira y coincide con bridge/config.ejemplo.json (simulador).
--
-- Cuentas de prueba (solo existen en la base local, en http://127.0.0.1:54321):
--   admin.sistema@local.test   / local-desarrollo-123   (admin_sistema)
--   admin.edificio@local.test  / local-desarrollo-123   (admin_edificio)

do $$
declare
  cuentas constant jsonb := '[
    {"id": "00000000-0000-4000-a000-000000000001", "email": "admin.sistema@local.test",  "nombre": "Sistema (local)",  "rol": "admin_sistema"},
    {"id": "00000000-0000-4000-a000-000000000002", "email": "admin.edificio@local.test", "nombre": "Edificio (local)", "rol": "admin_edificio"}
  ]';
  c jsonb;
begin
  for c in select * from jsonb_array_elements(cuentas) loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000', (c->>'id')::uuid, 'authenticated', 'authenticated',
      c->>'email', extensions.crypt('local-desarrollo-123', extensions.gen_salt('bf')), now(),
      '{"provider": "email", "providers": ["email"]}', '{}', now(), now(), '', '', '', ''
    );
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
      c->>'id', (c->>'id')::uuid,
      jsonb_build_object('sub', c->>'id', 'email', c->>'email', 'email_verified', true),
      'email', now(), now(), now()
    );
    insert into public.perfiles (id, nombre, rol)
    values ((c->>'id')::uuid, c->>'nombre', (c->>'rol')::public.rol_app);
  end loop;
end $$;

-- Mismo edificio (201–503); aparatos del simulador.
insert into public.apartamentos (numero, piso)
select (p * 100 + a)::text, p from generate_series(2, 5) p, generate_series(1, 3) a;

insert into public.lectores (device_id, nombre)
select d, 'Lector ' || d from generate_series(1, 8) d;

insert into public.controladoras (serie, ip, puerto, tipo) values
  ('SIM-A', '127.0.0.1', 8000, 'Simulada · 4 puertas'),
  ('SIM-B', '127.0.0.1', 8000, 'Simulada · 4 puertas');

insert into public.puertas (controladora_id, numero, nombre_fisico, uso)
select c.id, n,
       case n when 1 then 'Peatonal principal' when 2 then 'Peatonal recepción' when 3 then 'Garaje' end,
       case n when 1 then 'peatonal' when 2 then 'peatonal' when 3 then 'garaje' else 'sin_uso' end
from public.controladoras c, generate_series(1, 4) n;

insert into public.autoridades (nombre, descripcion) values
  ('Residentes', 'Puertas peatonales, a toda hora (prueba)');
insert into public.autoridad_puertas (autoridad_id, puerta_id)
select a.id, p.id from public.autoridades a, public.puertas p where p.uso = 'peatonal';
