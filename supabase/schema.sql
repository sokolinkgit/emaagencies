-- ============================================================================
--  PROFOUND CLAD — PRODUCT CATALOGUE / ADMIN CRUD SCHEMA (Supabase)
-- ============================================================================
--  Run this whole file once in the Supabase dashboard:
--    Project  ->  SQL Editor  ->  New query  ->  paste  ->  Run
--
--  What this file creates
--    1. public.products              the catalogue (starts empty — the admin adds pieces)
--    2. public.admin_settings        bcrypt hash of the admin password
--    3. public.admin_sessions        short-lived admin session tokens
--    4. public.admin_login_throttle  brute-force protection
--    5. RPCs used by the website:
--         admin_login(text)                        -> { ok, token, expires_at }
--         admin_session(uuid)                      -> { valid, expires_at }
--         admin_logout(uuid)                       -> { success }
--         list_products(uuid)                      -> jsonb[]  (READ)
--         admin_create_product(uuid, jsonb)        -> product (CREATE)
--         admin_update_product(uuid, uuid, jsonb)  -> product (UPDATE)
--         admin_delete_product(uuid, uuid)         -> { deleted } (DELETE)
--         admin_change_password(uuid, text)        -> { success }
--
--  Security model
--    * The catalogue is read ONLY through list_products(); the tables are not
--      readable or writable with the public (publishable / anon) API key.
--    * Writes require a session token issued by admin_login(), which checks a
--      bcrypt hash (pgcrypto) and locks out after repeated failures.
--    * Session tokens are stored hashed; the raw token only lives in the
--      browser tab (sessionStorage) for 12 hours.
--    * Admin password: @Profound#   (change it — see admin_change_password)
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- 1. CATALOGUE
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,
  name           text not null,
  description    text not null default '',
  category       text[] not null default '{}'::text[],
  category_label text not null default '',
  tag            text not null default '',
  image_url      text not null default '',
  image_fit      text not null default 'fit-top'
                 constraint products_image_fit_check
                 check (image_fit in ('fit-top', 'fit-center', 'fit-contain', 'fit-crop-screenshot')),
  note           text not null default 'WhatsApp to confirm size & availability',
  sort_order     integer not null default 100,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists products_sort_idx   on public.products (sort_order, code);
create index if not exists products_active_idx on public.products (is_active);

create or replace function public.products_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.products_touch_updated_at();

-- ----------------------------------------------------------------------------
-- 2. ADMIN PASSWORD, SESSIONS, LOGIN THROTTLE
-- ----------------------------------------------------------------------------
create table if not exists public.admin_settings (
  id            integer primary key default 1 check (id = 1),
  password_hash text not null,
  updated_at    timestamptz not null default now()
);

create table if not exists public.admin_sessions (
  id         uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '12 hours'
);

create index if not exists admin_sessions_expires_idx on public.admin_sessions (expires_at);

create table if not exists public.admin_login_throttle (
  id               integer primary key default 1 check (id = 1),
  failures         integer not null default 0,
  first_failure_at timestamptz,
  locked_until     timestamptz
);

-- Initial password hash (bcrypt). Idempotent: re-running never resets it.
do $$
begin
  perform set_config('search_path', 'public, extensions, pg_temp', false);
  insert into public.admin_settings (id, password_hash)
  values (1, crypt('@Profound#', gen_salt('bf', 12)))
  on conflict (id) do nothing;
  insert into public.admin_login_throttle (id) values (1)
  on conflict (id) do nothing;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. LOCK THE TABLES DOWN (no direct public API access)
-- ----------------------------------------------------------------------------
alter table public.products              enable row level security;
alter table public.admin_settings        enable row level security;
alter table public.admin_sessions        enable row level security;
alter table public.admin_login_throttle  enable row level security;

revoke all on public.products             from anon, authenticated;
revoke all on public.admin_settings       from anon, authenticated;
revoke all on public.admin_sessions       from anon, authenticated;
revoke all on public.admin_login_throttle from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. HELPERS
-- ----------------------------------------------------------------------------
-- Is this session token valid? Tokens are stored as sha256 hashes.
create or replace function public.ema_admin_ok(p_token uuid)
returns boolean
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select exists (
    select 1
    from public.admin_sessions s
    where s.token_hash = encode(digest(p_token::text, 'sha256'), 'hex')
      and s.expires_at > now()
  );
$$;

revoke all on function public.ema_admin_ok(uuid) from public, anon, authenticated;

create or replace function public.ema_require_admin(p_token uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  if not public.ema_admin_ok(p_token) then
    raise exception 'Your admin session has expired. Please log in again.'
      using errcode = '28000';
  end if;
end;
$$;

revoke all on function public.ema_require_admin(uuid) from public, anon, authenticated;

-- Turn the incoming jsonb payload into validated column values.
create or replace function public.ema_product_fields(p_product jsonb)
returns jsonb
language plpgsql
stable
set search_path = public, extensions, pg_temp
as $$
declare
  v_code text := nullif(btrim(coalesce(p_product->>'code', '')), '');
  v_name text := nullif(btrim(coalesce(p_product->>'name', '')), '');
  v_fit  text := coalesce(nullif(btrim(p_product->>'image_fit'), ''), 'fit-top');
  v_sort text := coalesce(p_product->>'sort_order', '');
begin
  if v_code is null then
    raise exception 'A product code is required (for example PC-001).';
  end if;
  if v_name is null then
    raise exception 'A product name is required.';
  end if;
  if v_fit not in ('fit-top', 'fit-center', 'fit-contain', 'fit-crop-screenshot') then
    raise exception 'Unknown image fit "%".', v_fit;
  end if;

  return jsonb_build_object(
    'code',           upper(v_code),
    'name',           v_name,
    'description',    btrim(coalesce(p_product->>'description', '')),
    'category',       (select coalesce(array_agg(btrim(elem)), '{}'::text[])
                       from jsonb_array_elements_text(coalesce(p_product->'category', '[]'::jsonb)) as elem
                       where btrim(elem) <> ''),
    'category_label', btrim(coalesce(p_product->>'category_label', '')),
    'tag',            btrim(coalesce(p_product->>'tag', '')),
    'image_url',      btrim(coalesce(p_product->>'image_url', '')),
    'image_fit',      v_fit,
    'note',           coalesce(nullif(btrim(coalesce(p_product->>'note', '')), ''),
                              'WhatsApp to confirm size & availability'),
    'sort_order',     case when v_sort ~ '^-?\d{1,9}$' then v_sort::integer else 100 end,
    'is_active',      coalesce((p_product->>'is_active')::boolean, true)
  );
end;
$$;

revoke all on function public.ema_product_fields(jsonb) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. AUTH RPCs
-- ----------------------------------------------------------------------------
create or replace function public.admin_login(p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_hash      text;
  v_locked    timestamptz;
  v_token     uuid;
  v_expires   timestamptz;
begin
  select locked_until into v_locked
  from public.admin_login_throttle where id = 1;

  -- NOTE: this function reports failures by returning { ok: false } instead of
  -- raising, because an exception would roll back the brute-force counter.
  if v_locked is not null and v_locked > now() then
    return jsonb_build_object(
      'ok', false,
      'error', 'Too many incorrect attempts. Please try again in a few minutes.'
    );
  end if;

  select password_hash into v_hash
  from public.admin_settings where id = 1;

  if v_hash is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'No admin password is configured. Run supabase/schema.sql first.'
    );
  end if;

  if crypt(coalesce(p_password, ''), v_hash) = v_hash then
    update public.admin_login_throttle
       set failures = 0, first_failure_at = null, locked_until = null
     where id = 1;

    delete from public.admin_sessions where expires_at <= now();

    v_token   := gen_random_uuid();
    v_expires := now() + interval '12 hours';

    insert into public.admin_sessions (token_hash, expires_at)
    values (encode(digest(v_token::text, 'sha256'), 'hex'), v_expires);

    return jsonb_build_object('ok', true, 'token', v_token, 'expires_at', v_expires);
  end if;

  insert into public.admin_login_throttle (id, failures, first_failure_at)
  values (1, 1, now())
  on conflict (id) do update
    set failures = case
          when public.admin_login_throttle.first_failure_at is null
            or public.admin_login_throttle.first_failure_at < now() - interval '10 minutes'
          then 1
          else public.admin_login_throttle.failures + 1
        end,
        first_failure_at = case
          when public.admin_login_throttle.first_failure_at is null
            or public.admin_login_throttle.first_failure_at < now() - interval '10 minutes'
          then now()
          else public.admin_login_throttle.first_failure_at
        end;

  update public.admin_login_throttle
     set locked_until = case when failures >= 5 then now() + interval '5 minutes' else null end
   where id = 1;

  return jsonb_build_object('ok', false, 'error', 'Incorrect password.');
end;
$$;

create or replace function public.admin_session(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_expires timestamptz;
begin
  select expires_at into v_expires
  from public.admin_sessions
  where token_hash = encode(digest(p_token::text, 'sha256'), 'hex')
    and expires_at > now();

  return jsonb_build_object(
    'valid', v_expires is not null,
    'expires_at', v_expires
  );
end;
$$;

create or replace function public.admin_logout(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  delete from public.admin_sessions
  where token_hash = encode(digest(p_token::text, 'sha256'), 'hex');
  return jsonb_build_object('success', true);
end;
$$;

create or replace function public.admin_change_password(p_token uuid, p_new_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform public.ema_require_admin(p_token);
  if p_new_password is null or length(p_new_password) < 8 then
    raise exception 'The new password must be at least 8 characters long.';
  end if;

  update public.admin_settings
     set password_hash = crypt(p_new_password, gen_salt('bf', 12)),
         updated_at = now()
   where id = 1;

  -- Sign out every other session.
  delete from public.admin_sessions;
  return jsonb_build_object('success', true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. CRUD RPCs
-- ----------------------------------------------------------------------------
-- READ — visitors get active products only; a valid admin token also sees hidden ones.
create or replace function public.list_products(p_token uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select coalesce(
           jsonb_agg(to_jsonb(p) order by p.sort_order, p.code),
           '[]'::jsonb
         )
  from public.products p
  where p.is_active
     or (p_token is not null and public.ema_admin_ok(p_token));
$$;

-- CREATE
create or replace function public.admin_create_product(p_token uuid, p_product jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_fields jsonb;
  v_row    public.products;
begin
  perform public.ema_require_admin(p_token);
  v_fields := public.ema_product_fields(coalesce(p_product, '{}'::jsonb));

  insert into public.products
    (code, name, description, category, category_label, tag,
     image_url, image_fit, note, sort_order, is_active)
  values
    (v_fields->>'code',
     v_fields->>'name',
     v_fields->>'description',
     (select coalesce(array_agg(elem), '{}'::text[])
        from jsonb_array_elements_text(v_fields->'category') as elem),
     v_fields->>'category_label',
     v_fields->>'tag',
     v_fields->>'image_url',
     v_fields->>'image_fit',
     v_fields->>'note',
     (v_fields->>'sort_order')::integer,
     (v_fields->>'is_active')::boolean)
  returning * into v_row;

  return to_jsonb(v_row);
exception
  when unique_violation then
    raise exception 'Product code % is already in use. Choose another code.', v_fields->>'code';
end;
$$;

-- UPDATE
create or replace function public.admin_update_product(p_token uuid, p_id uuid, p_product jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_fields jsonb;
  v_row    public.products;
begin
  perform public.ema_require_admin(p_token);

  if p_id is null then
    raise exception 'No product was selected.';
  end if;

  v_fields := public.ema_product_fields(coalesce(p_product, '{}'::jsonb));

  update public.products p
     set code           = v_fields->>'code',
         name           = v_fields->>'name',
         description    = v_fields->>'description',
         category       = (select coalesce(array_agg(elem), '{}'::text[])
                             from jsonb_array_elements_text(v_fields->'category') as elem),
         category_label = v_fields->>'category_label',
         tag            = v_fields->>'tag',
         image_url      = v_fields->>'image_url',
         image_fit      = v_fields->>'image_fit',
         note           = v_fields->>'note',
         sort_order     = (v_fields->>'sort_order')::integer,
         is_active      = (v_fields->>'is_active')::boolean,
         updated_at     = now()
   where p.id = p_id
  returning * into v_row;

  if v_row.id is null then
    raise exception 'That product no longer exists.';
  end if;

  return to_jsonb(v_row);
exception
  when unique_violation then
    raise exception 'Product code % is already in use. Choose another code.', v_fields->>'code';
end;
$$;

-- DELETE
create or replace function public.admin_delete_product(p_token uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_row public.products;
begin
  perform public.ema_require_admin(p_token);

  delete from public.products where id = p_id returning * into v_row;

  if v_row.id is null then
    raise exception 'That product no longer exists.';
  end if;

  return jsonb_build_object('deleted', true, 'id', v_row.id, 'code', v_row.code);
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. PERMISSIONS — only the RPCs are callable with the publishable key
-- ----------------------------------------------------------------------------
revoke all on function public.admin_login(text)                     from public;
revoke all on function public.admin_session(uuid)                   from public;
revoke all on function public.admin_logout(uuid)                    from public;
revoke all on function public.admin_change_password(uuid, text)     from public;
revoke all on function public.list_products(uuid)                   from public;
revoke all on function public.admin_create_product(uuid, jsonb)     from public;
revoke all on function public.admin_update_product(uuid, uuid, jsonb) from public;
revoke all on function public.admin_delete_product(uuid, uuid)      from public;

grant execute on function public.admin_login(text)                     to anon, authenticated;
grant execute on function public.admin_session(uuid)                   to anon, authenticated;
grant execute on function public.admin_logout(uuid)                    to anon, authenticated;
grant execute on function public.admin_change_password(uuid, text)     to anon, authenticated;
grant execute on function public.list_products(uuid)                   to anon, authenticated;
grant execute on function public.admin_create_product(uuid, jsonb)     to anon, authenticated;
grant execute on function public.admin_update_product(uuid, uuid, jsonb) to anon, authenticated;
grant execute on function public.admin_delete_product(uuid, uuid)      to anon, authenticated;

-- ----------------------------------------------------------------------------
-- ----------------------------------------------------------------------------
-- 8. THE CATALOGUE STARTS EMPTY
--    Profound Clad is a ladies' boutique (clothes / bags / jewellery / shoes).
--    No products are seeded: the admin adds pieces on the website itself
--    (Admin button -> "+ Add product"), stored with codes like PC-001 and
--    categories such as array['clothes'].
--
--    Existing EMA Agencies database? Run supabase/cutover-profound-clad.sql
--    once instead — it deletes every old product and sets the new password.
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- OPTIONAL: public image bucket for product photos
--   Create it with the dashboard (Storage -> New bucket -> "product-images",
--   Public), or uncomment and run the block below. Then upload a photo and
--   paste its public URL into the admin product form.
-- ----------------------------------------------------------------------------
-- insert into storage.buckets (id, name, public)
-- values ('product-images', 'product-images', true)
-- on conflict (id) do nothing;
--
-- drop policy if exists "product images are publicly readable" on storage.objects;
-- create policy "product images are publicly readable"
--   on storage.objects for select
--   using (bucket_id = 'product-images');

-- ----------------------------------------------------------------------------
-- Handy check after running: should return 0 — the Profound Clad catalogue starts empty.
-- ----------------------------------------------------------------------------
-- select count(*) as product_count from public.products;
-- select public.list_products(null) is not null as read_rpc_works;
