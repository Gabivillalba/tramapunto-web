-- Seguridad: las 6 vistas que Supabase marca como SECURITY DEFINER.
-- Orden para aplicarlo sin cortar nada:
--   1) Correr el PASO 1 (crea la función de verificación de certificados).
--   2) Publicar el sitio con certificado.html que usa la función.
--   3) Correr el PASO 2 (cierra las vistas).

-- PASO 1 — verificación de un certificado por su código, sin poder listar todos.
create or replace function public.verificar_certificado(p_codigo text)
returns table (codigo text, nombre_mostrado text, emitido_at timestamptz, curso text)
language sql stable security definer set search_path = public as $$
  select c.codigo, c.nombre_mostrado, c.emitido_at, cu.titulo
  from public.certificados c join public.cursos cu on cu.id = c.curso_id
  where c.codigo = p_codigo
  limit 1
$$;
revoke all on function public.verificar_certificado(text) from public;
grant execute on function public.verificar_certificado(text) to anon, authenticated;

-- PASO 2 — las vistas pasan a respetar los permisos de quien consulta y se
-- cierran al público. Ninguna la usa el sitio (lo pago se sirve desde la API).
alter view public.lecciones_publicas        set (security_invoker = on);
alter view public.prompts_publicos          set (security_invoker = on);
alter view public.recursos_publicos         set (security_invoker = on);
alter view public.certificados_verificacion set (security_invoker = on);
alter view public.postulantes_publicos      set (security_invoker = on);
alter view public.creators_publicos         set (security_invoker = on);
revoke select on public.lecciones_publicas, public.prompts_publicos, public.recursos_publicos,
                 public.certificados_verificacion, public.postulantes_publicos, public.creators_publicos
  from anon, authenticated;
