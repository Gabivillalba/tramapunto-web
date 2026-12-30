-- db/ejecutivo.sql
-- Módulo de campañas para el perfil "ejecutivo de cuentas".
-- Solo agrega tablas nuevas (prefijo ej_ + ejecutivos). No toca ninguna tabla existente.
-- RLS activado y sin políticas: el navegador no las lee ni las escribe; todo pasa por
-- /api/mi-perfil (service_role) después de validar la sesión y el rol en la campaña.

create table if not exists public.ejecutivos (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  nombre text,
  agencia text,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.ej_clientes (
  id uuid primary key default gen_random_uuid(),
  ejecutivo_id uuid not null references public.ejecutivos(id) on delete cascade,
  nombre text not null,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.ej_campanias (
  id uuid primary key default gen_random_uuid(),
  ejecutivo_id uuid not null references public.ejecutivos(id) on delete cascade,
  cliente_id uuid references public.ej_clientes(id) on delete set null,
  nombre text not null,
  tipo text not null default 'ugc',
  etapa int not null default 0 check (etapa between 0 and 5),
  estado text not null default 'activa' check (estado in ('activa','cerrada')),
  modulos text[] not null default array['brief','creatividades'],
  usa_kv boolean not null default true,
  marca_aprueba boolean not null default false,
  fecha_inicio date,
  fecha_fin date,
  brief jsonb not null default '{}'::jsonb,
  brief_version int not null default 1,
  brief_estado text not null default 'borrador' check (brief_estado in ('borrador','enviado','aprobado','cambios')),
  brief_nota text,
  reporte jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ej_miembros (
  id uuid primary key default gen_random_uuid(),
  campania_id uuid not null references public.ej_campanias(id) on delete cascade,
  email text not null,
  nombre text,
  rol text not null check (rol in ('equipo','marca','creador')),
  puesto text,
  created_at timestamptz not null default now(),
  unique (campania_id, email)
);

create table if not exists public.ej_piezas (
  id uuid primary key default gen_random_uuid(),
  campania_id uuid not null references public.ej_campanias(id) on delete cascade,
  es_kv boolean not null default false,
  titulo text not null,
  formato text,
  origen text,
  autor_email text,
  autor_nombre text,
  autor_rol text,
  estado text not null default 'pendiente' check (estado in ('pendiente','revision_marca','aprobada','cambios')),
  cambios_de text,
  version int not null default 1,
  url text,
  nota text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Un solo key visual por campaña.
create unique index if not exists ej_piezas_un_kv on public.ej_piezas (campania_id) where es_kv;

create table if not exists public.ej_versiones (
  id uuid primary key default gen_random_uuid(),
  pieza_id uuid not null references public.ej_piezas(id) on delete cascade,
  version int not null,
  url text,
  comentario text,
  subida_por text,
  created_at timestamptz not null default now()
);

create table if not exists public.ej_mensajes (
  id uuid primary key default gen_random_uuid(),
  campania_id uuid not null references public.ej_campanias(id) on delete cascade,
  autor_email text,
  autor_nombre text,
  autor_rol text,
  tipo text not null default 'msg' check (tipo in ('msg','evento')),
  texto text not null,
  created_at timestamptz not null default now()
);

-- Filas de los módulos que se suman por campaña (presupuesto, pauta, calendario, envíos).
create table if not exists public.ej_items (
  id uuid primary key default gen_random_uuid(),
  campania_id uuid not null references public.ej_campanias(id) on delete cascade,
  modulo text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ej_clientes_ej on public.ej_clientes (ejecutivo_id);
create index if not exists ej_campanias_ej on public.ej_campanias (ejecutivo_id);
create index if not exists ej_miembros_email on public.ej_miembros (email);
create index if not exists ej_miembros_camp on public.ej_miembros (campania_id);
create index if not exists ej_piezas_camp on public.ej_piezas (campania_id);
create index if not exists ej_versiones_pieza on public.ej_versiones (pieza_id);
create index if not exists ej_mensajes_camp on public.ej_mensajes (campania_id, created_at desc);
create index if not exists ej_items_camp on public.ej_items (campania_id, modulo);

do $$
declare t text;
begin
  foreach t in array array['ejecutivos','ej_clientes','ej_campanias','ej_miembros','ej_piezas','ej_versiones','ej_mensajes','ej_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
