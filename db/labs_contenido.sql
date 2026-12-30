-- ============================================================================
-- TRAMA. LABS — texto de las lecciones y recursos enlazados (dic 2026)
-- Aditivo e idempotente: no borra ni cambia datos existentes.
--   1) lecciones.contenido: el texto de la lección (se muestra debajo del video,
--      o solo, mientras el video está en producción). GATED: sale por el op.
--   2) recursos_banco.slug: las lecciones guardan sus recursos por slug
--      ({"slug":"plantilla-guion"}); con esta columna se resuelven contra el banco.
-- ============================================================================
alter table public.lecciones      add column if not exists contenido text;
alter table public.recursos_banco add column if not exists slug text;
create unique index if not exists recursos_banco_slug_key on public.recursos_banco (slug);

update public.recursos_banco set slug = v.slug
from (values
  ('Plantilla de guion UGC',           'plantilla-guion'),
  ('12 ganchos para copiar',           '12-ganchos'),
  ('Checklist de entrega a la marca',  'checklist-entrega'),
  ('Plantilla de prompt de video',     'plantilla-prompt-video'),
  ('Los 12 tipos de gancho',           '12-tipos-gancho'),
  ('Preset de subtítulos (CapCut)',    'preset-subtitulos'),
  ('Specs por red',                    'specs-por-red'),
  ('Lista de compras',                 'lista-compras')
) as v(titulo, slug)
where recursos_banco.titulo = v.titulo and recursos_banco.slug is null;
