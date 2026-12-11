-- Registro independiente de permisos para recibir canciones por WhatsApp.
-- Ejecutar una sola vez en Supabase > SQL Editor.
create table if not exists public.nova_bot_access (
  phone text primary key,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'revoked')),
  requested_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by text
);

alter table public.nova_bot_access enable row level security;

-- Solo el servidor de NOVA BOT, usando su clave privada, debe gestionar esta tabla.
revoke all on table public.nova_bot_access from anon, authenticated;

grant all on table public.nova_bot_access to service_role;
