-- ============================================================================
--  PROFOUND CLAD: products, admin sign-in and photo uploads (Supabase)
-- ============================================================================
--  RUN THIS ONCE
--    1. Supabase dashboard -> SQL Editor -> New query -> paste this whole file
--       -> Run. If Supabase warns that the query is destructive, confirm it:
--       part 1 deletes the previous owner's products and password on purpose.
--    2. New query -> run this one line with the real password in the quotes:
--
--         select public.pc_set_admin_password('the-admin-password');
--
--  Do not type the real password into this file. The repository is public.
--
--  Running the file again later is safe: it keeps your products and password.
--
--  HOW IT IS PROTECTED
--    * The tables cannot be read or written with the public API key. The website
--      can only call the pc_* functions granted in part 7.
--    * Every change needs a session token from pc_admin_login(), which checks a
--      bcrypt hash and locks for 5 minutes after 5 wrong passwords.
--    * Session tokens last 12 hours and are stored hashed.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- 1. HANDOVER: remove the previous owner's products, password and sessions.
--    Runs only while the old EMA Agencies setup is present, so it can never
--    touch anything of yours on a later run.
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.ema_admin_ok(uuid)') is not null then
    drop function if exists public.list_products(uuid);
    drop function if exists public.admin_create_product(uuid, jsonb);
    drop function if exists public.admin_update_product(uuid, uuid, jsonb);
    drop function if exists public.admin_delete_product(uuid, uuid);
    drop function if exists public.admin_login(text);
    drop function if exists public.admin_session(uuid);
    drop function if exists public.admin_logout(uuid);
    drop function if exists public.admin_change_password(uuid, text);
    drop function if exists public.ema_product_fields(jsonb);
    drop function if exists public.ema_require_admin(uuid);
    drop function if exists public.ema_admin_ok(uuid);
    drop table if exists public.products;
    drop table if exists public.admin_sessions;
    drop table if exists public.admin_settings;
    drop table if exists public.admin_login_throttle;
    drop function if exists public.products_touch_updated_at();
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. TABLES
-- ----------------------------------------------------------------------------
create sequence if not exists public.pc_product_code_seq;

create table if not exists public.pc_products (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,                    -- PC-001, set automatically
  name        text not null check (btrim(name) <> ''),
  category    text not null check (category in ('clothes', 'bags', 'jewellery', 'shoes')),
  description text not null default '',
  price_kes   integer check (price_kes > 0),           -- optional
  sizes       text not null default '',                -- optional, e.g. "S, M, L"
  tag         text not null default '',                -- optional, e.g. "New in"
  image_url   text not null check (btrim(image_url) <> ''),
  image_fit   text not null default 'top' check (image_fit in ('top', 'center', 'whole')),
  is_pinned   boolean not null default false,          -- pinned products show first
  is_active   boolean not null default true,           -- false hides it from visitors
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.pc_admin (
  id               integer primary key default 1 check (id = 1),
  password_hash    text not null,
  failures         integer not null default 0,
  first_failure_at timestamptz,
  locked_until     timestamptz,
  updated_at       timestamptz not null default now()
);

create table if not exists public.pc_admin_sessions (
  token_hash text primary key,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- One row per photo the admin is about to upload (see part 6).
create table if not exists public.pc_photo_tickets (
  path       text primary key,
  expires_at timestamptz not null
);

alter table public.pc_products       enable row level security;
alter table public.pc_admin          enable row level security;
alter table public.pc_admin_sessions enable row level security;
alter table public.pc_photo_tickets  enable row level security;

revoke all on table public.pc_products, public.pc_admin, public.pc_admin_sessions,
                    public.pc_photo_tickets from public, anon, authenticated;
revoke all on sequence public.pc_product_code_seq from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. PASSWORD AND SESSION HELPERS (not callable from the website)
-- ----------------------------------------------------------------------------
-- Sets or changes the admin password and signs out every open session.
-- Run it from the SQL Editor only.
create or replace function public.pc_set_admin_password(p_password text)
returns text
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  if length(coalesce(p_password, '')) < 8 then
    raise exception 'Choose an admin password with at least 8 characters.';
  end if;

  insert into public.pc_admin (id, password_hash)
  values (1, crypt(p_password, gen_salt('bf', 12)))
  on conflict (id) do update
    set password_hash    = excluded.password_hash,
        failures         = 0,
        first_failure_at = null,
        locked_until     = null,
        updated_at       = now();

  delete from public.pc_admin_sessions where true;
  return 'Admin password saved. You can sign in on the website now.';
end;
$$;

create or replace function public.pc_token_hash(p_token uuid)
returns text
language sql
immutable
set search_path = public, extensions, pg_temp
as $$
  select encode(sha256(convert_to(p_token::text, 'UTF8')), 'hex');
$$;

create or replace function public.pc_is_admin(p_token uuid)
returns boolean
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1
    from public.pc_admin_sessions s
    where s.token_hash = public.pc_token_hash(p_token)
      and s.expires_at > now()
  );
$$;

create or replace function public.pc_require_admin(p_token uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  if not public.pc_is_admin(p_token) then
    raise exception 'Your admin session has ended. Sign in again.' using errcode = '28000';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. SIGN IN / OUT
-- ----------------------------------------------------------------------------
-- Wrong passwords are reported by returning { ok: false }. Raising an error
-- here would roll back the failure counter that stops password guessing.
create or replace function public.pc_admin_login(p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_admin    public.pc_admin;
  v_token    uuid;
  v_expires  timestamptz;
  v_failures integer;
begin
  select * into v_admin from public.pc_admin where id = 1 for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_password', 'error',
      'No admin password has been set yet. In the Supabase SQL Editor, run: '
      || 'select public.pc_set_admin_password(''your password'');');
  end if;

  if v_admin.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'error',
      'Too many wrong attempts. Wait 5 minutes, then try again.');
  end if;

  if crypt(coalesce(p_password, ''), v_admin.password_hash) = v_admin.password_hash then
    update public.pc_admin
       set failures = 0, first_failure_at = null, locked_until = null
     where id = 1;
    delete from public.pc_admin_sessions where expires_at <= now();

    v_token   := gen_random_uuid();
    v_expires := now() + interval '12 hours';
    insert into public.pc_admin_sessions (token_hash, expires_at)
    values (public.pc_token_hash(v_token), v_expires);

    return jsonb_build_object('ok', true, 'token', v_token, 'expires_at', v_expires);
  end if;

  -- Count wrong passwords inside a 10-minute window; the 5th locks sign-in.
  v_failures := case
    when v_admin.first_failure_at > now() - interval '10 minutes' then v_admin.failures + 1
    else 1
  end;
  update public.pc_admin
     set failures         = case when v_failures >= 5 then 0 else v_failures end,
         first_failure_at = case when v_failures >= 5 then null
                                 when v_failures = 1 then now()
                                 else first_failure_at end,
         locked_until     = case when v_failures >= 5 then now() + interval '5 minutes' end
   where id = 1;

  return jsonb_build_object('ok', false, 'reason', 'wrong_password', 'error',
    'That password is not right. Check it and try again.');
end;
$$;

create or replace function public.pc_admin_session(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object('valid', public.pc_is_admin(p_token));
$$;

create or replace function public.pc_admin_logout(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  delete from public.pc_admin_sessions where token_hash = public.pc_token_hash(p_token);
  return jsonb_build_object('ok', true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. PRODUCTS
-- ----------------------------------------------------------------------------
-- Visitors get visible products. A signed-in admin also gets hidden ones.
create or replace function public.pc_list_products(p_token uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select coalesce(
    jsonb_agg(to_jsonb(p) order by p.is_pinned desc, p.created_at desc, p.code desc),
    '[]'::jsonb
  )
  from public.pc_products p
  where p.is_active or (select public.pc_is_admin(p_token));
$$;

-- p_id null adds a product, otherwise that product is updated.
create or replace function public.pc_admin_save_product(p_token uuid, p_id uuid, p_product jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_name     text    := btrim(coalesce(p_product->>'name', ''));
  v_category text    := btrim(coalesce(p_product->>'category', ''));
  v_image    text    := btrim(coalesce(p_product->>'image_url', ''));
  v_fit      text    := coalesce(nullif(btrim(p_product->>'image_fit'), ''), 'top');
  v_price    text    := btrim(coalesce(p_product->>'price_kes', ''));
  v_about    text    := btrim(coalesce(p_product->>'description', ''));
  v_sizes    text    := btrim(coalesce(p_product->>'sizes', ''));
  v_tag      text    := btrim(coalesce(p_product->>'tag', ''));
  v_pinned   boolean := coalesce((p_product->>'is_pinned')::boolean, false);
  v_active   boolean := coalesce((p_product->>'is_active')::boolean, true);
  v_number   text;
  v_row      public.pc_products;
begin
  perform public.pc_require_admin(p_token);

  if v_name = '' then
    raise exception 'Give the product a name.';
  end if;
  if v_category not in ('clothes', 'bags', 'jewellery', 'shoes') then
    raise exception 'Choose a category: clothes, bags, jewellery or shoes.';
  end if;
  if v_image = '' then
    raise exception 'Add a photo of the product.';
  end if;
  if v_fit not in ('top', 'center', 'whole') then
    raise exception 'Unknown photo framing "%".', v_fit;
  end if;
  if v_price <> '' and v_price !~ '^0*[1-9][0-9]{0,7}$' then
    raise exception 'Write the price in whole shillings, for example 2500.';
  end if;

  if p_id is null then
    v_number := nextval('public.pc_product_code_seq')::text;
    insert into public.pc_products
      (code, name, category, description, price_kes, sizes, tag,
       image_url, image_fit, is_pinned, is_active)
    values
      ('PC-' || lpad(v_number, greatest(3, length(v_number)), '0'),
       v_name, v_category, v_about, nullif(v_price, '')::integer, v_sizes, v_tag,
       v_image, v_fit, v_pinned, v_active)
    returning * into v_row;
  else
    update public.pc_products
       set name        = v_name,
           category    = v_category,
           description = v_about,
           price_kes   = nullif(v_price, '')::integer,
           sizes       = v_sizes,
           tag         = v_tag,
           image_url   = v_image,
           image_fit   = v_fit,
           is_pinned   = v_pinned,
           is_active   = v_active,
           updated_at  = now()
     where id = p_id
    returning * into v_row;

    if not found then
      raise exception 'That product no longer exists. Reload the page.';
    end if;
  end if;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.pc_admin_delete_product(p_token uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_code text;
begin
  perform public.pc_require_admin(p_token);

  delete from public.pc_products where id = p_id returning code into v_code;
  if not found then
    raise exception 'That product no longer exists. Reload the page.';
  end if;

  return jsonb_build_object('ok', true, 'code', v_code);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. PHOTO UPLOADS
--    The website uploads straight to the public "pc-photos" bucket. To upload,
--    the admin first asks for a ticket: a random file name that works for 10
--    minutes. Storage accepts a file only if its name matches an open ticket, so
--    visitors cannot upload anything.
-- ----------------------------------------------------------------------------
create or replace function public.pc_admin_photo_ticket(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_path text;
begin
  perform public.pc_require_admin(p_token);

  delete from public.pc_photo_tickets where expires_at <= now();
  v_path := to_char(now(), 'YYYY-MM') || '/' || gen_random_uuid() || '.jpg';
  insert into public.pc_photo_tickets (path, expires_at)
  values (v_path, now() + interval '10 minutes');

  return jsonb_build_object('bucket', 'pc-photos', 'path', v_path);
end;
$$;

create or replace function public.pc_photo_ticket_ok(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1 from public.pc_photo_tickets t
    where t.path = p_path and t.expires_at > now()
  );
$$;

-- If Storage refuses this part, everything else still installs: products can be
-- added with a photo link, and the last query below reports photo_upload_ready.
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('pc-photos', 'pc-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update
    set public             = excluded.public,
        file_size_limit    = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  drop policy if exists "pc admin photo upload" on storage.objects;
  create policy "pc admin photo upload" on storage.objects
    for insert to anon, authenticated
    with check (bucket_id = 'pc-photos' and public.pc_photo_ticket_ok(name));
exception when others then
  raise warning 'Photo uploads were not set up: %', sqlerrm;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. WHAT THE WEBSITE MAY CALL
-- ----------------------------------------------------------------------------
revoke all on function public.pc_set_admin_password(text) from public, anon, authenticated;
revoke all on function public.pc_token_hash(uuid)         from public, anon, authenticated;
revoke all on function public.pc_is_admin(uuid)           from public, anon, authenticated;
revoke all on function public.pc_require_admin(uuid)      from public, anon, authenticated;

revoke all on function public.pc_admin_login(text)                         from public;
revoke all on function public.pc_admin_session(uuid)                       from public;
revoke all on function public.pc_admin_logout(uuid)                        from public;
revoke all on function public.pc_list_products(uuid)                       from public;
revoke all on function public.pc_admin_save_product(uuid, uuid, jsonb)     from public;
revoke all on function public.pc_admin_delete_product(uuid, uuid)          from public;
revoke all on function public.pc_admin_photo_ticket(uuid)                  from public;
revoke all on function public.pc_photo_ticket_ok(text)                     from public;

grant execute on function public.pc_admin_login(text)                      to anon, authenticated;
grant execute on function public.pc_admin_session(uuid)                    to anon, authenticated;
grant execute on function public.pc_admin_logout(uuid)                     to anon, authenticated;
grant execute on function public.pc_list_products(uuid)                    to anon, authenticated;
grant execute on function public.pc_admin_save_product(uuid, uuid, jsonb)  to anon, authenticated;
grant execute on function public.pc_admin_delete_product(uuid, uuid)       to anon, authenticated;
grant execute on function public.pc_admin_photo_ticket(uuid)               to anon, authenticated;
grant execute on function public.pc_photo_ticket_ok(text)                  to anon, authenticated;

notify pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- 8. RESULT: one row. After the first run expect 0 products, false, true.
--    admin_password_is_set turns true once you run pc_set_admin_password().
-- ----------------------------------------------------------------------------
select
  (select count(*) from public.pc_products)           as products,
  exists (select 1 from public.pc_admin where id = 1) as admin_password_is_set,
  exists (select 1 from storage.buckets where id = 'pc-photos')
    and exists (select 1 from pg_policies
                where schemaname = 'storage' and tablename = 'objects'
                  and policyname = 'pc admin photo upload') as photo_upload_ready;
