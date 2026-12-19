# EMA Agencies

Static storefront (HTML / CSS / vanilla JS) with a password-protected admin mode
backed by Supabase. Visitors and admins see the **same website**; admins simply
get add / edit / delete controls on the collection plus a floating log-out pill.

```
index.html          storefront markup
styles.css          storefront + admin styles
script.js           nav, slideshow, reviews, logo, image fallback
products-data.js    bundled catalogue (offline fallback / first paint)
store.js            catalogue store: Supabase RPC client, cards, filters
admin.js            password sign in, product CRUD, log out
supabase/schema.sql the entire database: tables, RLS, auth + CRUD functions, seed
christmas.css       festive Christmas decorative layer (additive styles only)
christmas.js        builds the decorations: frame, garlands, ornaments, snow, lights
```

The Christmas decoration layer is purely additive: `christmas.js` appends
aria-hidden ornament clusters to the outer page margins, section edges and
corners (never over photos, text, buttons, navigation or forms) and disables
itself for `prefers-reduced-motion`. Remove the two `<link>`/`<script>` tags in
`index.html` to return to the undecorated site.

---

## 1. Local preview

```sh
python3 -m http.server 3000 --bind 0.0.0.0
```

Then open `http://localhost:3000`.

The site still renders the full 44-product catalogue from `products-data.js` if
Supabase is unreachable, so nothing looks broken offline. Editing requires the
database (see below).

---

## 2. Set up Supabase (one time)

1. Open your project → **SQL Editor** → **New query**.
2. Paste the whole of [`supabase/schema.sql`](supabase/schema.sql) and press **Run**.

That single file creates:

| Object | Purpose |
| --- | --- |
| `public.products` | the catalogue (44 existing products seeded, `on conflict do nothing`) |
| `public.admin_settings` | bcrypt hash of the admin password |
| `public.admin_sessions` | session tokens (stored hashed, 12-hour expiry) |
| `public.admin_login_throttle` | lockout after 5 wrong passwords in 10 minutes |
| `list_products`, `admin_create_product`, `admin_update_product`, `admin_delete_product` | **read + full CRUD** |
| `admin_login`, `admin_session`, `admin_logout`, `admin_change_password` | sign in / out |

Connection details are already wired in `store.js`:

```js
SUPABASE_URL = 'https://egwzpwjsvzadfpuybwui.supabase.co'
SUPABASE_KEY = 'sb_publishable_WNE4J_MKPa_kf6tlN2S7cw_bzxtKJGe'
```

Those are public (publishable) values and are safe to ship in the browser. All
writes require an admin session token, so the key alone cannot change anything.

> Re-running `schema.sql` is safe: it never overwrites products or the password you
> have already set.

---

## 3. Admin access

1. Click the **Admin** button at the **top right** of the website (next to
   *Request quote*).
2. Enter the admin password — **no username**.

The seeded password is `Ema2026@` (stored as a bcrypt hash, not plain text).
Change it after setup — see §7.

When signed in:

- the site looks exactly as visitors see it — there is **no separate dashboard**;
- the collection gets an **+ Add product** button and an **Edit / Delete** pair on
  every card;
- a **floating “Admin mode · Log out”** pill sits at the top right;
- hidden products appear with a “Hidden from visitors” tag and dashed border;
- the session lasts 12 hours, for that browser tab only (`sessionStorage`).

Log out with the floating pill. The Admin header button also re-opens the website
as usual once signed out.

---

## 4. What an admin can do

**Create** — *+ Add product* → code (defaults to the next `EMA-xxx`), name,
description, card category label, badge, photo URL, crop, sort order, one or more
collection categories, footnote and visibility → **Publish product**.

**Edit** — *Edit* on any card. The form is prefilled; saving updates the live
storefront immediately.

**Delete** — *Delete* on any card, confirmed in a dialog.

Categories drive the storefront filters: `Medical wear`, `Lab coats`, `PPE`,
`Footwear`, `School uniforms`, `Graduation sashes`. Sort order controls the
position in the grid (lowest first, then product code).

### Product images

The form takes an **image URL**:

- a photo already in this repo — pick one from the “reuse an existing photo”
  dropdown, or use e.g. `products/WhatsApp Image …jpeg`;
- a Supabase Storage public URL: create a **public** bucket (e.g.
  `product-images`), upload the photo, then copy its public URL into the form.
  The optional block at the bottom of `schema.sql` creates that bucket with
  public read access.

Failed images fall back to `assets/photo-unavailable.svg` — no broken icons.

---

## 5. How data flows

- On load, `store.js` calls `POST /rest/v1/rpc/list_products`. Visitors receive
  active products only; a valid admin token also returns hidden ones.
- The bundled catalogue paints first, then the database replaces it.
- Every write goes through a Supabase function that verifies the session token
  server-side before touching a row.

---

## 6. Security model

- Password checked **server-side** with bcrypt (`pgcrypto`); it is never embedded
  in the JavaScript.
- Session token is a random UUID, stored **hashed** (SHA-256) in `admin_sessions`,
  expires after 12 hours, and is kept only in `sessionStorage` for the tab.
- Five wrong passwords in ten minutes lock sign-in for five minutes.
- `products` and the admin tables have RLS enabled and **no direct grants** to the
  `anon` / `authenticated` roles — the RPCs are the only way in.
- Admin-only RPCs raise an error when the token is missing, expired or revoked.
- All product text is rendered with `textContent`, so admin-entered HTML cannot
  inject scripts.

Because `supabase/schema.sql` contains the seeded password in plain text, treat it
as a bootstrap secret: change the password after setup and avoid publishing the
file with the real password in a public repository.

---

## 7. Change the admin password

From the SQL editor (simplest — replace the value):

```sql
update public.admin_settings
   set password_hash = crypt('YourNewPassword', gen_salt('bf', 12)),
       updated_at = now();

delete from public.admin_sessions;   -- sign out every existing session
```

The direct `update` above is the practical option — it needs no session. There is
also an RPC for changing the password from the app with a signed-in token
(`admin_change_password(token, new_password)`, minimum 8 characters), which
revokes all sessions afterwards.

---

## 8. SQL reference

### CRUD functions (used by the website)

```sql
-- READ: active products for everyone, everything for a valid admin token
select public.list_products(null);
select public.list_products('<token>'::uuid);

-- CREATE
select public.admin_create_product('<token>'::uuid, jsonb_build_object(
  'code', 'EMA-045',
  'name', 'Navy Surgical Cap',
  'description', 'Soft tie-back cap for theatre and ward shifts.',
  'category', jsonb_build_array('scrubs'),
  'category_label', 'MEDICAL WEAR & UNIFORMS',
  'tag', 'NEW',
  'image_url', 'products/example.jpg',
  'image_fit', 'fit-top',
  'note', 'Sizes & availability on request',
  'sort_order', 45,
  'is_active', true
));

-- UPDATE (same payload as create; the row is replaced with these values)
select public.admin_update_product('<token>'::uuid, '<product-id>'::uuid, jsonb_build_object(
  'code', 'EMA-045',
  'name', 'Navy Surgical Cap',
  'description', 'Updated description.',
  'category', jsonb_build_array('scrubs', 'ppe'),
  'category_label', 'MEDICAL WEAR & UNIFORMS',
  'tag', '',
  'image_url', 'products/example.jpg',
  'image_fit', 'fit-contain',
  'note', 'Sizes & availability on request',
  'sort_order', 45,
  'is_active', false
));

-- DELETE
select public.admin_delete_product('<token>'::uuid, '<product-id>'::uuid);
```

### Raw table CRUD (SQL editor / service role only)

```sql
select * from public.products order by sort_order, code;

insert into public.products (code, name, description, category, category_label, image_url)
values ('EMA-046', 'Theatre Cap', 'Tie-back cap.', array['scrubs'], 'MEDICAL WEAR & UNIFORMS', 'products/x.jpg');

update public.products set name = 'Theatre Cap (navy)' where code = 'EMA-046';

delete from public.products where code = 'EMA-046';
```

The tables are intentionally unreachable with the publishable key; use the RPCs
from the browser, or the dashboard/SQL editor as above.

---

## 9. Notes & limits

- Static hosting only — no server, build step or npm dependencies.
- The catalogue is public data; the admin password is the only secret.
- Sessions are per tab. Closing the tab signs you out.
- Deleting a product is permanent (no soft delete). Hide instead by unchecking
  *Visible on the storefront*.
- `admin_login` returns `{ ok: true, token, expires_at }` on success and
  `{ ok: false, error }` on failure — deliberate, so failed attempts are still
  recorded for the lockout.
