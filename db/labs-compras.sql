-- TRAMA. LABS: compras de pago único (desbloqueos aparte de la suscripción).
-- Una fila por pago aprobado de MercadoPago. La escribe api/mp-webhook.js
-- (external_reference 'labsprod|<producto>|<email>'), la lee api/mi-perfil.js.
create table if not exists public.labs_compras (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  producto text not null,
  mp_payment_id text unique,
  monto numeric,
  moneda text default 'ARS',
  estado text not null default 'pagado' check (estado in ('pagado','devuelto','cortesia')),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists labs_compras_email_idx on public.labs_compras (email, producto);
alter table public.labs_compras enable row level security;
-- Sin políticas: solo el service_role (las funciones del servidor) lee y escribe.

insert into public.config (clave, valor) values ('precio_animados', '30000')
on conflict (clave) do nothing;
