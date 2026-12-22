# Profound Clad

Website for Profound Clad, a ladies' boutique in Thika Town. It shows clothes,
bags, jewellery and shoes, and customers order on WhatsApp (0722 583 659).

Plain HTML, CSS and JavaScript with no build step. Products, photos and the
admin sign-in live in Supabase.

## Set up the database (once)

1. Open the Supabase project, then **SQL Editor** > **New query**.
2. Paste all of [`supabase/schema.sql`](supabase/schema.sql) and press **Run**.
   Supabase warns that the query is destructive. That is expected: it permanently
   deletes the previous owner's products and admin password.
3. Open another new query and set the admin password:

   ```sql
   select public.pc_set_admin_password('the-admin-password');
   ```

Run step 3 again at any time to change the password. It signs out every device.
Never write the real password in this repository, because the repository is public.

Running `schema.sql` again is safe. It keeps your products and password.

## Manage the shop

Press **Admin** at the top of the site (on a phone: **Menu** > **Admin sign in**)
and enter the password. There is no username.

- **Add product**: a photo, name and category are required. Price, sizes and
  description are optional. The product code (`PC-001`) is set for you.
- **Edit** and **Delete** appear under every product. Deleting is permanent.
- **More options** lets you put a label such as "New in" on the photo, show a
  product first, change how the photo is cropped, or hide a product.

Sign-in lasts 12 hours, or until you log out or close the tab. Five wrong
passwords lock sign-in for 5 minutes.

Photos are shrunk in the browser before upload, to at most 1400 pixels, so the
shop stays quick on mobile data. Photos of deleted products stay in the
`pc-photos` storage bucket. Remove them in the Supabase dashboard if you need
the space.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page, plus the admin windows |
| `styles.css` | All styling. Colours are at the top, under `:root` |
| `store.js` | Loads products and draws the shop. Holds the Supabase address |
| `admin.js` | Sign-in, and adding, editing and deleting products |
| `script.js` | Phone menu, and the Christmas lights (1 December to 6 January) |
| `supabase/schema.sql` | The whole database |
| `assets/profoundclad.jpeg` | The original logo |
| `assets/brand/` | Logo pieces cut from the original, icons, link preview image |
| `assets/photos/` | Campaign photos, generated with AI. They do not show real stock |
| `assets/fonts/` | Bodoni Moda and Jost, with their licences |

## Preview on your computer

```sh
python3 -m http.server 3000
```

Then open `http://localhost:3000`. It uses the live database, so changes made as
admin are real.

## If the web address changes

Update the `og:image` address in `index.html`, so WhatsApp and Facebook keep
showing the preview picture when someone shares the site.

## How it is protected

- The browser only holds Supabase's publishable key, which is meant to be public.
  The database tables cannot be read or changed with it directly.
- The database checks the password against a bcrypt hash and requires a valid
  session for every change.
- A photo upload needs a one-time file name that only a signed-in admin can
  request, and it expires after 10 minutes.
