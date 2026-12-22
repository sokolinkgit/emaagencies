-- ============================================================================
--  PROFOUND CLAD — ONE-TIME CUTOVER FOR THE EXISTING SUPABASE PROJECT
-- ============================================================================
--  Run this ONCE in the Supabase dashboard:
--    Project  ->  SQL Editor  ->  New query  ->  paste this whole file  ->  Run
--
--  The site changed ownership: it is now Profound Clad, a ladies' boutique
--  in Thika Town. This script performs the ownership cutover on the database
--  that previously held the EMA Agencies catalogue:
--
--    1. Deletes EVERY old product (medical wear, scrubs, PPE, uniforms...).
--       The Profound Clad catalogue starts empty — pieces are added by the
--       admin on the website afterwards.
--    2. Sets the admin password to the new password:  @Profound#
--    3. Signs out every existing admin session (everyone must log in again
--       with the new password). The old password stops working immediately.
--    4. Updates the default card footnote to the boutique wording.
--
--  Safe to run more than once: it simply empties the catalogue and resets
--  the password again. Only run it while you really want an empty shop.
--
--  Brand-new Supabase project instead? Run supabase/schema.sql — it already
--  creates the same tables/functions with the Profound Clad password and an
--  empty catalogue, so you do not need this file there.
-- ============================================================================

-- 1. Drop every product from the previous ownership.
delete from public.products;

-- 2. New admin password for Profound Clad (bcrypt-hashed by pgcrypto).
update public.admin_settings
   set password_hash = crypt('@Profound#', gen_salt('bf', 12)),
       updated_at    = now()
 where id = 1;

-- 3. Revoke all admin sessions issued under the old ownership.
delete from public.admin_sessions;

-- Clear any login-throttle lockout carried over from the old site.
update public.admin_login_throttle
   set failures = 0, first_failure_at = null, locked_until = null
 where id = 1;

-- 4. Boutique wording for new products' card footnote.
alter table public.products
  alter column note set default 'WhatsApp to confirm size & availability';

-- ----------------------------------------------------------------------------
-- Handy checks after running (expect: 0 products, password row updated).
-- ----------------------------------------------------------------------------
-- select count(*) as products_remaining from public.products;
-- select id, updated_at from public.admin_settings;
