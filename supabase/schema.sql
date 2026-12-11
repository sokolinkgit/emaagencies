-- ============================================================================
--  EMA AGENCIES — PRODUCT CATALOGUE / ADMIN CRUD SCHEMA (Supabase)
-- ============================================================================
--  Run this whole file once in the Supabase dashboard:
--    Project  ->  SQL Editor  ->  New query  ->  paste  ->  Run
--
--  What this file creates
--    1. public.products              the catalogue (44 items seeded at the end)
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
--    * Admin password: Ema2026@   (change it — see admin_change_password)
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
  note           text not null default 'Sizes & availability on request',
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
  values (1, crypt('Ema2026@', gen_salt('bf', 12)))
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
    raise exception 'A product code is required (for example EMA-045).';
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
                              'Sizes & availability on request'),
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
-- 8. SEED THE CURRENT STOREFRONT CATALOGUE (44 products)
--    on conflict do nothing, so re-running this file never overwrites edits.
-- ----------------------------------------------------------------------------
insert into public.products
  (code, name, description, category, category_label, tag, image_url, image_fit, note, sort_order)
values
  ('EMA-001', 'Navy Heartbeat Cargo Scrub Set', 'Embroidered heartbeat chest detail with utility cargo trousers.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'SIGNATURE SET', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.38%20(3).jpeg', 'fit-top', 'Sizes & availability on request', 1),
  ('EMA-002', 'Maroon Heartbeat Scrub Set', 'Rich maroon V-neck scrub set with contrast stitching and heartbeat embroidery.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'SIGNATURE SET', 'products/WhatsApp%20Image%202026-11-26%20at%2018.38.19%20(1).jpeg', 'fit-top', 'Sizes & availability on request', 2),
  ('EMA-003', 'Unisex White Doctor’s Lab Coats', 'Crisp tailored long-sleeve white coats designed for doctors and clinical teams.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'PROFESSIONAL WEAR', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.47%20(1).jpeg', 'fit-top', 'Sizes & availability on request', 3),
  ('EMA-004', 'Reflective Heavy-Duty Work Overalls', 'Durable multi-pocket industrial coveralls with reflective strips and custom logo branding.', array['ppe']::text[], 'PPE & WORK OVERALLS', 'WORK OVERALLS', 'products/WhatsApp%20Image%202026-11-26%20at%2018.38.19.jpeg', 'fit-contain', 'Sizes & availability on request', 4),
  ('EMA-005', 'Safety Boots & Gumboots Collection', 'Leather work shoes, heavy-duty safety boots and waterproof gumboots in multiple styles.', array['footwear']::text[], 'MEDICAL & SAFETY FOOTWEAR', 'FOOTWEAR RANGE', 'products/WhatsApp%20Image%202026-11-26%20at%2018.40.45.jpeg', 'fit-contain', 'Sizes & availability on request', 5),
  ('EMA-006', 'Multi-Colour Branded Dustcoats', 'White, royal blue, maroon, navy, grey and green dustcoats with custom logo embroidery.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'CUSTOM BRANDED', 'products/WhatsApp%20Image%202026-11-26%20at%2018.39.57.jpeg', 'fit-contain', 'Sizes & availability on request', 6),
  ('EMA-007', 'Ceil Blue & Teal Scrub Sets', 'Breathable unisex V-neck scrub sets in fresh ceil blue and surgical teal.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'STUDIO DUO', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.42%20(3).jpeg', 'fit-top', 'Sizes & availability on request', 7),
  ('EMA-008', 'Complete PPE & Safety Equipment', 'Hard hats, goggles, respirators, high-vis vests, ear protection and industrial safety gear.', array['ppe']::text[], 'PPE & WORK OVERALLS', 'FULL PPE CATALOG', 'products/WhatsApp%20Image%202026-11-26%20at%2018.40.44.jpeg', 'fit-contain', 'Sizes & availability on request', 8),
  ('EMA-009', 'Pastel & Bright Women’s Scrubs', 'Modern women’s scrub sets available in lime, pink, mint, lavender, sky blue and yellow.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'COLOUR COLLECTION', 'products/WhatsApp%20Image%202026-11-26%20at%2018.38.20.jpeg', 'fit-contain', 'Sizes & availability on request', 9),
  ('EMA-010', 'His & Hers Clinical Tunic Uniforms', 'Crisp white short-sleeve clinical tunics with navy piping paired with dark trousers.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'UNIFORM DUO', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.48%20(2).jpeg', 'fit-top', 'Sizes & availability on request', 10),
  ('EMA-011', 'Men’s Long-Sleeve Doctor’s Lab Coat', 'Structured white lab coat with notched lapels and deep front pockets.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'CLINICAL CLASSIC', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.43%20(1).jpeg', 'fit-top', 'Sizes & availability on request', 11),
  ('EMA-012', 'Multi-Colour Reflective Coveralls', 'Full-length industrial overalls with high-visibility tape across nine colourways.', array['ppe']::text[], 'PPE & WORK OVERALLS', 'SAFETY OVERALLS', 'products/WhatsApp%20Image%202026-11-26%20at%2018.39.57%20(1).jpeg', 'fit-contain', 'Sizes & availability on request', 12),
  ('EMA-013', 'Slate Blue Nursing Dress & White Clogs', 'Tailored short-sleeve nursing dress paired with ventilated white medical clogs.', array['scrubs','footwear']::text[], 'UNIFORMS & FOOTWEAR', 'UNIFORM & CLOGS', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.46.jpeg', 'fit-contain', 'Sizes & availability on request', 13),
  ('EMA-014', 'White Clinical Tunic & Medical Clogs', 'Clean white piped clinical tunic, navy trousers and slip-on white nursing clogs.', array['scrubs','footwear']::text[], 'UNIFORMS & FOOTWEAR', 'UNIFORM & CLOGS', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.45.jpeg', 'fit-contain', 'Sizes & availability on request', 14),
  ('EMA-015', 'Classic Black & Hot Pink Scrub Sets', 'Sharp black and vibrant hot pink scrub sets tailored for comfortable long shifts.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'UNISEX EDIT', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.44.jpeg', 'fit-top', 'Sizes & availability on request', 15),
  ('EMA-016', 'Red Heavy-Duty Lab & Workshop Dustcoat', 'Button-front red protective dustcoat with chest and hip pockets for lab or industrial use.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'INDUSTRIAL COAT', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.49.jpeg', 'fit-contain', 'Sizes & availability on request', 16),
  ('EMA-017', 'Orchid Purple & Burgundy Scrub Sets', 'Rich orchid purple and deep burgundy V-neck scrub uniforms for clinical teams.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'STUDIO DUO', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.43%20(2).jpeg', 'fit-top', 'Sizes & availability on request', 17),
  ('EMA-018', 'Embroidered Short-Sleeve Clinical Coat', 'White short-sleeve button-front coat with custom hospital logo embroidery.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'CUSTOM EMBROIDERY', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.37%20(1).jpeg', 'fit-center', 'Sizes & availability on request', 18),
  ('EMA-019', 'Short-Sleeve Clinical Coat (Back View)', 'Clean structured back seam and neat shoulder tailoring for all-day clinical comfort.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'TAILORED FINISH', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.37%20(2).jpeg', 'fit-center', 'Sizes & availability on request', 19),
  ('EMA-020', 'Men’s Surgical Teal Scrub Set', 'Classic surgical teal V-neck top and matching utility trousers built for daily wear.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'MEN’S WEAR', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.48%20(3).jpeg', 'fit-top', 'Sizes & availability on request', 20),
  ('EMA-021', 'Women’s Wine Burgundy Scrub Set', 'Flattering wine-toned medical scrub set with convenient pockets and easy-care fabric.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'WOMEN’S WEAR', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.49%20(1).jpeg', 'fit-top', 'Sizes & availability on request', 21),
  ('EMA-022', 'Classic White Long-Sleeve Lab Coat', 'Everyday white button-up laboratory and doctor’s coat with front patch pockets.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'LAB ESSENTIAL', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.38.jpeg', 'fit-center', 'Sizes & availability on request', 22),
  ('EMA-023', 'Hospital Scrub Colour Collection', 'Nine department-ready colours from black and navy to green, purple, pink and white coats.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'DEPARTMENT GUIDE', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.42%20(2).jpeg', 'fit-contain', 'Sizes & availability on request', 23),
  ('EMA-024', 'Deep Eggplant & Berry Wine Scrub Sets', 'Coordinated deep purple and berry medical scrub sets for individuals and clinics.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'UNISEX EDIT', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.47%20(2).jpeg', 'fit-top', 'Sizes & availability on request', 24),
  ('EMA-025', 'White Doctor’s Coats (Team Pairing)', 'Matched unisex white clinical coats styled over navy and charcoal scrub uniforms.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'TEAM STYLING', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.44%20(2).jpeg', 'fit-top', 'Sizes & availability on request', 25),
  ('EMA-026', 'Button-Placket Nurse Tunic (Navy Trim)', 'White short-sleeve tunic featuring a contrast navy button placket and pocket piping.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'CLINICAL TUNIC', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.46%20(3).jpeg', 'fit-top', 'Sizes & availability on request', 26),
  ('EMA-027', 'Plum Magenta V-Neck Scrub Top', 'Vibrant plum-magenta medical scrub top with deep lower pockets and soft breathable feel.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'REAL STOCK', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.41%20(1).jpeg', 'fit-top', 'Sizes & availability on request', 27),
  ('EMA-028', 'Assorted Classic Medical Scrubs Rack', 'Everyday scrub sets ready for clinic and hospital orders in blues, navy and pink.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'BULK COLOURS', 'products/WhatsApp%20Image%202026-11-26%20at%2018.44.42.jpeg', 'fit-contain', 'Sizes & availability on request', 28),
  ('EMA-029', 'Women’s White Clinical Lab Coat', 'Knee-length white clinical coat layered smoothly over dresses or scrub sets.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'WOMEN’S WEAR', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.45%20(2).jpeg', 'fit-top', 'Sizes & availability on request', 29),
  ('EMA-030', 'Men’s Deep Maroon V-Neck Scrub Set', 'Classic maroon medical scrub set offering a relaxed, professional clinical fit.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'MEN’S WEAR', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.45%20(1).jpeg', 'fit-top', 'Sizes & availability on request', 30),
  ('EMA-031', 'Mandarin-Collar White Clinical Tunic', 'Modern mandarin-collar white uniform tunic accented with refined navy trim.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'CLINICAL TUNIC', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.48%20(1).jpeg', 'fit-top', 'Sizes & availability on request', 31),
  ('EMA-032', 'Navy Blue Scrub Set & Lab Coat', 'Timeless deep navy medical scrubs paired with a crisp white clinical lab coat.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'COMPLETE LOOK', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.43.jpeg', 'fit-top', 'Sizes & availability on request', 32),
  ('EMA-033', 'Men’s Tailored White Lab Coat', 'Clean-lined white long-sleeve doctor’s coat offering ease of movement on busy rounds.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'TAILORED FIT', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.46%20(2).jpeg', 'fit-top', 'Sizes & availability on request', 33),
  ('EMA-034', 'Orchid Purple Women’s Scrub Set', 'Standout orchid purple V-neck top and matching trousers for effortless shift comfort.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'WOMEN’S WEAR', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.44%20(1).jpeg', 'fit-top', 'Sizes & availability on request', 34),
  ('EMA-035', 'Piped White Nursing Tunic', 'Practical short-sleeve nursing tunic with angled hip pockets and crisp navy trim.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'CLINICAL TUNIC', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.45%20(3).jpeg', 'fit-top', 'Sizes & availability on request', 35),
  ('EMA-036', 'Women’s Classic Long Lab Coat', 'Full-length tailored white doctor’s coat styled over plum medical scrubs.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'WOMEN’S WEAR', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.47.jpeg', 'fit-top', 'Sizes & availability on request', 36),
  ('EMA-037', 'Black & Fuchsia Unisex Scrub Sets', 'Full-length view of our classic black and vibrant fuchsia pink scrub sets.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'FULL LENGTH', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.46%20(1).jpeg', 'fit-top', 'Sizes & availability on request', 37),
  ('EMA-038', 'Turquoise Relaxed-Fit Scrub Set', 'Bright turquoise V-neck top and cargo-pocket trousers designed for all-day ease.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'COLOUR EDIT', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.41.jpeg', 'fit-top', 'Sizes & availability on request', 38),
  ('EMA-039', 'Men’s Full-Length Clinical Lab Coat', 'Classic white long-sleeve medical coat paired over vibrant purple scrub trousers.', array['coats']::text[], 'LAB COATS & DUSTCOATS', 'MEN’S WEAR', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.48.jpeg', 'fit-top', 'Sizes & availability on request', 39),
  ('EMA-040', 'Soft Sky Blue V-Neck Scrub Top', 'Lightweight sky blue scrub top with a smooth neckline for warm clinical shifts.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'EVERYDAY TOP', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.41%20(2).jpeg', 'fit-top', 'Sizes & availability on request', 40),
  ('EMA-041', 'Royal Blue Medical Scrub Sets', 'Rich royal blue cotton-blend scrub sets available for individual and bulk orders.', array['scrubs']::text[], 'MEDICAL WEAR & UNIFORMS', 'STOCK READY', 'products/WhatsApp%20Image%202026-11-26%20at%2018.45.42.jpeg', 'fit-contain', 'Sizes & availability on request', 41),
  ('EMA-042', 'Complete School Uniforms & Sportswear', 'Shirts, trousers, skirts, dresses, blazers, sweaters, fleece jackets, tracksuits and socks for all levels.', array['school']::text[], 'SCHOOL UNIFORMS & SPORTSWEAR', 'FULL SCHOOL RANGE', 'products/WhatsApp%20Image%202026-11-29%20at%2019.14.14.jpeg', 'fit-contain', 'Sizes & availability on request', 42),
  ('EMA-043', 'Black & Gold Custom Graduation Sash', 'Black satin graduation stole with gold and royal blue trim, personalised with name, crest and class year.', array['graduation']::text[], 'GRADUATION SASHES & STOLES', 'CUSTOM EMBROIDERY', 'products/WhatsApp%20Image%202026-11-29%20at%2019.14.14%20(1).jpeg', 'fit-crop-screenshot', 'Customisation & availability on request', 43),
  ('EMA-044', 'White & Orange Custom Graduation Sash', 'White satin graduation sash with bright orange piping, customised with university logo, name and course.', array['graduation']::text[], 'GRADUATION SASHES & STOLES', 'CUSTOM STOLE', 'products/WhatsApp%20Image%202026-11-29%20at%2019.14.15.jpeg', 'fit-contain', 'Customisation & availability on request', 44)
on conflict (code) do nothing;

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
-- Handy check after running: should return 1 row with 44 products.
-- ----------------------------------------------------------------------------
-- select count(*) as seeded_products from public.products;
-- select public.list_products(null) is not null as read_rpc_works;
