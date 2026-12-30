-- Gestión de cuentas: listado de piezas con specs, asignación y link al original.
alter table public.ej_piezas add column if not exists necesidad text;
alter table public.ej_piezas add column if not exists specs jsonb not null default '{}'::jsonb;
alter table public.ej_piezas add column if not exists fecha_entrega date;
alter table public.ej_piezas add column if not exists original_url text;
alter table public.ej_versiones add column if not exists original_url text;
alter table public.ej_piezas drop constraint if exists ej_piezas_estado_check;
alter table public.ej_piezas add constraint ej_piezas_estado_check
  check (estado in ('por_subir','pendiente','revision_marca','aprobada','cambios'));
