# Profound Clad — Thika Town Ladies' Boutique

> **Dress Better, Feel Greater.**

Profound Clad is a ladies' boutique in **Thika Town, Kenya**, selling:

- **Clothes**
- **Bags**
- **Jewellery**
- **Shoes**

**Call / WhatsApp: [0722 583 659](tel:+254722583659)** · WhatsApp: `https://wa.me/254722583659`

Theme colours: **pink, white and black** (matching the logo in `assets/profoundclad.jpeg`).

The site is a static storefront (HTML / CSS / vanilla JS) with a password-protected
admin mode backed by Supabase. **The catalogue starts empty** — the admin adds pieces
on the live site; nothing is pre-loaded.

```
index.html                         storefront markup
styles.css                         storefront + admin styles (pink / white / black)
script.js                          nav, reveal animations, category tiles, year
products-data.js                   bundled catalogue (EMPTY — offline fallback)
store.js                           catalogue store: Supabase RPC client, cards, filters
admin.js                           password sign in, product CRUD, log out
assets/profoundclad.jpeg           Profound Clad logo
assets/hero-boutique.jpg           hero photography
supabase/schema.sql                full database setup for a brand-new project
supabase/cutover-profound-clad.sql one-time switch-over for the OLD database
```

---

## 1. Local preview

```sh
python3 -m http.server 3000 --bind 0.0.0.0
```

Then open `http://localhost:3000`. The boutique renders empty (with a friendly
“rail is being dressed” state) until the admin adds products.

---

## 2. Database setup — read this first

The catalogue and admin password live in **Supabase**. Pick your path:

### A. Existing project (this site previously ran EMA Agencies) — run the cutover ONCE

1. Open your Supabase project → **SQL Editor** → **New query**.
2. Paste the whole of [`supabase/cutover-profound-clad.sql`](supabase/cutover-profound-clad.sql) and press **Run**.

That one script:

- **deletes every old product** (the previous medical-wear catalogue),
- sets the admin password to **`@Profound#`** (old password stops working),
- signs out every existing admin session,
- updates the default product footnote wording.

Until you run it, the website politely hides any old medical-wear rows still in the
database (they simply never display), but the **old password will still be the one the
database checks** — so run the cutover before your first admin login.

### B. Brand-new Supabase project — run the full schema

1. Create the project, then open **SQL Editor** → **New query**.
2. Paste the whole of [`supabase/schema.sql`](supabase/schema.sql) and press **Run**.

That creates the tables, the read + CRUD + auth functions, an **empty** catalogue, and
the admin password **`@Profound#`** (stored as a bcrypt hash).

Connection details are already wired in `store.js`:

```js
SUPABASE_URL = 'https://egwzpwjsvzadfpuybwui.supabase.co'
SUPABASE_KEY = 'sb_publishable_WNE4J_MKPa_kf6tlN2S7cw_bzxtKJGe'
```

These are public (publishable) values and are safe to ship in the browser. All writes
require an admin session token, so the key alone cannot change anything.

> **Already ran `schema.sql` for the old shop?** Don't re-run it to change the
> password — re-running never resets an existing password or products. Use the cutover
> script in §2A instead.

---

## 3. Admin access

1. Click the **Admin** button at the **top right** of the website.
2. Enter the password — **no username**:

```
@Profound#
```

When signed in:

- the site looks exactly as visitors see it — there is **no separate dashboard**;
- the boutique gets an **+ Add product** button and **Edit / Delete** on every card;
- a **floating “Admin mode · Log out”** pill sits on the right;
- hidden products appear with a “Hidden from visitors” tag and dashed border;
- the session lasts 12 hours, for that browser tab only (`sessionStorage`).

Log out with the floating pill. The Admin header button scrolls you to the boutique
once signed in.

---

## 4. Adding products (the shop starts empty)

**+ Add product** → fill in:

- **Product code** — e.g. `PC-001` (the form suggests the next `PC-xxx` automatically)
- **Product name** — e.g. “Hot Pink Satin Wrap Dress”
- **Description**, **Badge** (optional, e.g. `NEW IN`)
- **Card category label** — e.g. `CLOTHES`, `BAGS`, `JEWELLERY`, `SHOES`
- **Photo URL** — upload the photo to Supabase Storage (public bucket `product-images`,
  see the optional block at the bottom of `schema.sql`) or any public host, then paste
  its public link. Failed photos fall back to a graceful placeholder.
- **Boutique categories** — tick one or more: **Clothes · Bags · Jewellery · Shoes**
  (these drive the shop filters and the category tiles on the homepage)
- **Sort order**, **footnote**, and **Visible on the boutique** → **Publish product**

The piece appears on the boutique instantly, and its **Order on WhatsApp** button
opens a chat to **0722 583 659** with the product name and code pre-filled.

**Edit** — *Edit* on any card. **Delete** — *Delete* on any card, confirmed in a dialog.
Hide instead of deleting by unticking *Visible on the boutique*.

---

## 5. How data flows

- On load, `store.js` calls `POST /rest/v1/rpc/list_products`. Visitors receive active
  products only; a valid admin token also returns hidden ones.
- The bundled (empty) catalogue paints first, then the database replaces it.
- Every write goes through a Supabase function that verifies the session token
  server-side before touching a row.
- As a safety net during the ownership change, the storefront never displays rows
  tagged with the old medical categories — only `clothes`, `bags`, `jewellery`, `shoes`.

---

## 6. Security model

- Password checked **server-side** with bcrypt (`pgcrypto`); it is never embedded in
  the JavaScript.
- Session token is a random UUID, stored **hashed** (SHA-256) in `admin_sessions`,
  expires after 12 hours, and is kept only in `sessionStorage` for the tab.
- Five wrong passwords in ten minutes lock sign-in for five minutes.
- `products` and the admin tables have RLS enabled and **no direct grants** to the
  `anon` / `authenticated` roles — the RPCs are the only way in.
- Admin-only RPCs raise an error when the token is missing, expired or revoked.
- All product text is rendered with `textContent`, so admin-entered HTML cannot
  inject scripts.

> The bootstrap password `@Profound#` appears in `supabase/schema.sql` /
> `supabase/cutover-profound-clad.sql` so a fresh setup works immediately. Keep this
> repository private, and change the password (§7) whenever you want a new one.

---

## 7. Change the admin password

From the SQL editor (simplest — replace the value):

```sql
update public.admin_settings
   set password_hash = crypt('YourNewPassword', gen_salt('bf', 12)),
       updated_at = now();

delete from public.admin_sessions;   -- sign out every existing session
```

There is also an RPC for changing the password from the app with a signed-in token
(`admin_change_password(token, new_password)`, minimum 8 characters), which revokes
all sessions afterwards.

---

## 8. SQL reference

```sql
-- READ: active products for everyone, everything for a valid admin token
select public.list_products(null);
select public.list_products('<token>'::uuid);

-- CREATE (same payload shape the website sends)
select public.admin_create_product('<token>'::uuid, jsonb_build_object(
  'code', 'PC-001',
  'name', 'Hot Pink Satin Wrap Dress',
  'description', 'Flowing satin wrap dress — made to turn heads.',
  'category', jsonb_build_array('clothes'),
  'category_label', 'CLOTHES',
  'tag', 'NEW IN',
  'image_url', 'https://…/product-images/pc-001.jpg',
  'image_fit', 'fit-top',
  'note', 'WhatsApp to confirm size & availability',
  'sort_order', 1,
  'is_active', true
));

-- UPDATE (same payload; the row is replaced) / DELETE
select public.admin_update_product('<token>'::uuid, '<product-id>'::uuid, jsonb_build_object(
  'code', 'PC-001', 'name', 'Hot Pink Satin Wrap Dress (updated)',
  'description', 'Updated description.',
  'category', jsonb_build_array('clothes'), 'category_label', 'CLOTHES',
  'tag', '', 'image_url', 'https://…/pc-001.jpg', 'image_fit', 'fit-top',
  'note', 'WhatsApp to confirm size & availability',
  'sort_order', 1, 'is_active', true
));
select public.admin_delete_product('<token>'::uuid, '<product-id>'::uuid);
```

---

## 9. Notes & limits

- Static hosting only — no server, build step or npm dependencies.
- The catalogue is public data; the admin password is the only secret.
- Sessions are per tab. Closing the tab signs you out.
- Deleting a product is permanent (no soft delete).
- `admin_login` returns `{ ok: true, token, expires_at }` on success and
  `{ ok: false, error }` on failure — deliberate, so failed attempts are still
  recorded for the lockout.
