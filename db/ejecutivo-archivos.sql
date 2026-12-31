-- Gestión de cuentas: una entrega puede llevar varios archivos (por ejemplo, las slides de un carrusel).
alter table public.ej_piezas add column if not exists archivos jsonb not null default '[]'::jsonb;
alter table public.ej_versiones add column if not exists archivos jsonb not null default '[]'::jsonb;
