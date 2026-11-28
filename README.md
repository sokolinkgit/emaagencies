# EMA Agencies

Static storefront built with HTML, CSS and JavaScript. Serve this directory with any static web server, for example:

```sh
python3 -m http.server 3000 --bind 0.0.0.0
```

## Product imagery & quote flow

- All collection product cards, hero imagery, collection highlights slideshow and About section use local photographs from `products/`.
- Pricing has been removed across the storefront; every product card features a **Request Quote** button linking to a prefilled WhatsApp quote request for that item.
- Duplicate uploads and promotional/price-stamped flyers in `products/` are kept in the folder untouched and omitted from the price-free storefront cards.

## Logo

`assets/Ema Agencies Medical Wear Banner.png` is loaded automatically by `script.js` to replace the text brand mark.
