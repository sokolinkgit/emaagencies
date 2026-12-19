/* ==========================================================================
   CHRISTMAS DECORATIONS — an additive festive layer for the storefront.
   --------------------------------------------------------------------------
   Everything this file creates is purely decorative and confined to the OUTER
   MARGINS, PAGE EDGES, SECTION EDGES AND CORNERS of the site. It never covers
   photographs, headings, paragraphs, buttons, links, navigation, forms or any
   existing content, and it never intercepts clicks (pointer-events: none).

   Nothing in the existing site is changed, moved or removed — this script only
   appends new nodes inside two kinds of hosts:
     • #xmas-frame  — one fixed, full-viewport decorative frame (lights, hanging
                     ornaments, edge garlands, snow, sparkles).
     • .xmas-* hosts — small reusable ornament clusters injected into the outer
                     margin beside each section, plus festive light rows along
                     a few section edges.

   All markup is aria-hidden and keyboard-transparent. Animations are CSS-only
   (transform/opacity) and are disabled for prefers-reduced-motion.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------- deterministic RNG (stable layout between loads) ------- */
  var seed = 20261219;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function randBetween(a, b) { return a + rand() * (b - a); }

  /* ---------------- palette ---------------------------------------------- */
  var C = {
    greenDeep: '#0c3d26', green: '#17613e', greenMid: '#2e8b5c', greenLight: '#4fae7c',
    red: '#b3202e', redDeep: '#841322', redLight: '#d64b57',
    gold: '#c99a3f', goldLight: '#f2d98c', goldDeep: '#9a722a',
    silver: '#c9d3dd', silverLight: '#eef3f8', warm: '#ffe3a8'
  };
  var BAUBLES = {
    red: ['#ef7d84', '#b3202e', '#8c1220'],
    gold: ['#f6e3ae', '#d9a948', '#9a722a'],
    silver: ['#ffffff', '#c9d3dd', '#8fa0b1'],
    green: ['#5cba8b', '#1f7a4d', '#0c3d26']
  };

  /* ---------------- tiny SVG builder ------------------------------------- */
  var gradCount = 0;
  function Svg(w, h, cls) {
    this.w = w; this.h = h; this.cls = cls || '';
    this.defs = []; this.body = [];
  }
  Svg.prototype.lin = function (c1, c2, x1, y1, x2, y2) {
    var id = 'xg' + (++gradCount);
    this.defs.push('<linearGradient id="' + id + '" x1="' + x1 + '" y1="' + y1 +
      '" x2="' + x2 + '" y2="' + y2 + '"><stop offset="0" stop-color="' + c1 +
      '"/><stop offset="1" stop-color="' + c2 + '"/></linearGradient>');
    return 'url(#' + id + ')';
  };
  Svg.prototype.rad = function (c1, c2, c3, cx, cy, r) {
    var id = 'xg' + (++gradCount);
    this.defs.push('<radialGradient id="' + id + '" cx="' + cx + '" cy="' + cy +
      '" r="' + r + '"><stop offset="0" stop-color="' + c1 +
      '"/><stop offset="0.55" stop-color="' + c2 +
      '"/><stop offset="1" stop-color="' + c3 + '"/></radialGradient>');
    return 'url(#' + id + ')';
  };
  Svg.prototype.add = function (s) { this.body.push(s); return this; };
  Svg.prototype.out = function (extraCls) {
    return '<svg class="' + (this.cls + ' ' + (extraCls || '')).trim() +
      '" viewBox="0 0 ' + this.w + ' ' + this.h +
      '" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet">' +
      (this.defs.length ? '<defs>' + this.defs.join('') + '</defs>' : '') +
      this.body.join('') + '</svg>';
  };

  /* ---------------- ornaments (atoms) ------------------------------------ */

  function atomBauble(s, x, y, r, key, thread) {
    var pal = BAUBLES[key] || BAUBLES.red;
    var fill = s.rad(pal[0], pal[1], pal[2], '34%', '28%', '82%');
    var cap = s.lin(C.goldLight, C.goldDeep, 0, 0, 0, 1);
    var out = '';
    if (thread) {
      out += '<path d="M' + x + ' ' + (y - r - thread) + ' V' + (y - r - 3) +
        '" stroke="' + C.gold + '" stroke-width="1" opacity=".85" fill="none"/>';
    }
    out += '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + fill + '"/>';
    out += '<ellipse cx="' + (x - r * 0.36) + '" cy="' + (y - r * 0.42) + '" rx="' + (r * 0.30) +
      '" ry="' + (r * 0.48) + '" fill="#ffffff" opacity=".42" transform="rotate(-24 ' +
      (x - r * 0.36) + ' ' + (y - r * 0.42) + ')"/>';
    out += '<rect x="' + (x - r * 0.28) + '" y="' + (y - r - 3.6) + '" width="' + (r * 0.56) +
      '" height="4.4" rx="1.3" fill="' + cap + '"/>';
    out += '<circle cx="' + x + '" cy="' + (y - r - 4.8) + '" r="1.7" fill="none" stroke="' +
      C.gold + '" stroke-width="1"/>';
    return out;
  }

  function bowSVG(cx, cy, sc, color) {
    return '<g transform="translate(' + cx + ',' + cy + ') scale(' + sc + ')" fill="' + color + '">' +
      '<path d="M0 0 C-6 -8 -18 -9 -19 -2 C-20 5 -8 6 0 0 Z"/>' +
      '<path d="M0 0 C6 -8 18 -9 19 -2 C20 5 8 6 0 0 Z"/>' +
      '<path d="M-2 1 L-9 13 L-3 9 Z"/>' +
      '<path d="M2 1 L9 13 L3 9 Z"/>' +
      '<circle cx="0" cy="0" r="3.1"/></g>';
  }

  function atomBell(s, x, y, sc) {
    var body = s.rad('#f6e3ae', '#d9a948', '#9a722a', '35%', '22%', '88%');
    var goldD = s.lin(C.goldLight, C.goldDeep, 0, 0, 0, 1);
    return '<g transform="translate(' + x + ',' + y + ') scale(' + sc + ')">' +
      '<path d="M0 -2 C0 -2 -8 -1 -9 6 C-10 11 -15 15 -18 19 L18 19 C15 15 10 11 9 6 C8 -1 0 -2 0 -2 Z" fill="' + body + '"/>' +
      '<ellipse cx="0" cy="19.6" rx="19" ry="3.6" fill="' + goldD + '"/>' +
      '<circle cx="0" cy="25" r="3.5" fill="#a97f28"/>' +
      '<rect x="-1.6" y="-6.5" width="3.2" height="5" rx="1.2" fill="' + goldD + '"/>' +
      bowSVG(0, -8, 0.92, C.red) + '</g>';
  }

  function starPath(cx, cy, rOut, rIn, points, rot) {
    var d = '';
    for (var i = 0; i < points * 2; i++) {
      var r = i % 2 ? rIn : rOut;
      var a = (Math.PI / points) * i - Math.PI / 2 + (rot || 0);
      d += (i ? ' L' : 'M') + (cx + Math.cos(a) * r).toFixed(1) + ' ' + (cy + Math.sin(a) * r).toFixed(1);
    }
    return d + ' Z';
  }

  function atomStar(s, x, y, r, rot) {
    var fill = s.rad('#f6e3ae', '#d9a948', '#9a722a', '35%', '30%', '78%');
    return '<path d="' + starPath(x, y, r, r * 0.45, 5, rot || 0) + '" fill="' + fill +
      '" stroke="' + C.goldDeep + '" stroke-width="0.6"/>' +
      '<path d="' + starPath(x, y, r * 0.5, r * 0.22, 5, rot || 0) + '" fill="#fff8e6" opacity=".5"/>';
  }

  function atomCane(s, x, y, sc, rot) {
    var hook = 'M0 34 V12 A9 9 0 0 1 18 12 V17';
    return '<g transform="translate(' + x + ',' + y + ') rotate(' + (rot || 0) + ') scale(' + sc + ')">' +
      '<path d="' + hook + '" fill="none" stroke="' + C.redDeep + '" stroke-width="10.4" stroke-linecap="round"/>' +
      '<path d="' + hook + '" fill="none" stroke="#ffffff" stroke-width="8.8" stroke-linecap="round"/>' +
      '<path d="' + hook + '" fill="none" stroke="' + C.redLight + '" stroke-width="8.8" stroke-dasharray="4.2 5.2"/>' +
      '</g>';
  }

  function atomGift(s, x, y, sc) {
    var box = s.lin(C.greenMid, C.greenDeep, 0, 0, 0, 1);
    var lid = s.lin(C.redLight, C.redDeep, 0, 0, 0, 1);
    var rib = s.lin(C.goldLight, C.gold, 0, 0, 1, 1);
    return '<g transform="translate(' + x + ',' + y + ') scale(' + sc + ')">' +
      '<rect x="-16" y="-10" width="32" height="24" rx="2.5" fill="' + box + '"/>' +
      '<rect x="-18.5" y="-14.5" width="37" height="8" rx="2.2" fill="' + lid + '"/>' +
      '<rect x="-3.4" y="-14.5" width="6.8" height="24" fill="' + rib + '"/>' +
      bowSVG(0, -14, 0.72, C.redLight) + '</g>';
  }

  function atomWreath(s, x, y, r) {
    var ring = s.lin(C.greenMid, C.greenDeep, 0, 0, 1, 1);
    var out = '<g transform="translate(' + x + ',' + y + ')">';
    out += '<circle cx="0" cy="0" r="' + r + '" fill="none" stroke="' + ring +
      '" stroke-width="' + (r * 0.44).toFixed(1) + '"/>';
    for (var i = 0; i < 34; i++) {
      var a = (i / 34) * Math.PI * 2;
      var c = Math.cos(a), sn = Math.sin(a);
      out += '<line x1="' + (c * r * 0.82).toFixed(1) + '" y1="' + (sn * r * 0.82).toFixed(1) +
        '" x2="' + (c * r * 1.13 + sn * 3).toFixed(1) + '" y2="' + (sn * r * 1.13 - c * 3).toFixed(1) +
        '" stroke="' + (i % 2 ? C.greenMid : C.greenLight) + '" stroke-width="1.8" stroke-linecap="round"/>';
    }
    var baubles = [[-2.35, 'red'], [-0.72, 'gold'], [0.55, 'silver'], [2.5, 'green'], [1.35, 'red']];
    for (var b = 0; b < baubles.length; b++) {
      out += atomBauble(s, Math.cos(baubles[b][0]) * r, Math.sin(baubles[b][0]) * r, r * 0.17, baubles[b][1], 0);
    }
    for (var d = 0; d < 7; d++) {
      var da = 0.4 + d * 0.86;
      out += '<circle cx="' + (Math.cos(da) * r * 0.97).toFixed(1) + '" cy="' +
        (Math.sin(da) * r * 0.97).toFixed(1) + '" r="1.6" fill="' + C.goldLight + '"/>';
    }
    out += bowSVG(0, r * 1.16, r * 0.052, C.red) + '</g>';
    return out;
  }

  function atomSprig(s, x, y, sc, rot, tone) {
    var stem = [C.green, C.greenMid, C.greenDeep][tone % 3];
    var needle = [C.greenMid, C.greenLight, C.green][tone % 3];
    var out = '<g transform="translate(' + x + ',' + y + ') rotate(' + rot + ') scale(' + sc + ')">';
    out += '<path d="M0 0 Q40 -12 86 -6" fill="none" stroke="' + stem + '" stroke-width="2.6" stroke-linecap="round"/>';
    for (var i = 0; i <= 12; i++) {
      var t = i / 12;
      var px = 2 * (1 - t) * t * 40 + t * t * 86;
      var py = 2 * (1 - t) * t * -12 + t * t * -6;
      var len = 15 - 7 * t;
      for (var sgn = -1; sgn <= 1; sgn += 2) {
        var ang = (-8 + sgn * (58 + randBetween(-8, 8))) * Math.PI / 180;
        var ex = px + Math.cos(ang) * len, ey = py + Math.sin(ang) * len;
        out += '<line x1="' + px.toFixed(1) + '" y1="' + py.toFixed(1) + '" x2="' + ex.toFixed(1) +
          '" y2="' + ey.toFixed(1) + '" stroke="' + needle + '" stroke-width="2" stroke-linecap="round"/>';
      }
    }
    out += '</g>';
    return out;
  }

  function atomTree(s, x, y, sc) {
    var t1 = s.lin('#2e8b5c', '#14603c', 0, 0, 0, 1);
    var out = '<g transform="translate(' + x + ',' + y + ') scale(' + sc + ')">';
    out += '<rect x="-3" y="18" width="6" height="9" rx="1.5" fill="#7a5228"/>';
    out += '<path d="M0 -26 L-20 2 L20 2 Z" fill="' + t1 + '"/>';
    out += '<path d="M0 -14 L-25 12 L25 12 Z" fill="' + t1 + '"/>';
    out += '<path d="M0 -2 L-30 22 L30 22 Z" fill="' + t1 + '"/>';
    out += atomStar(s, 0, -31, 7, 0);
    out += atomBauble(s, -12, 8, 4.4, 'red', 0);
    out += atomBauble(s, 12, 13, 4.4, 'gold', 0);
    out += atomBauble(s, -2, -2, 4, 'silver', 0);
    out += '<circle cx="16" cy="-1" r="1.7" fill="' + C.goldLight + '"/>' +
      '<circle cx="-18" cy="18" r="1.7" fill="' + C.goldLight + '"/>' +
      '<circle cx="8" cy="20" r="1.7" fill="' + C.goldLight + '"/>';
    out += '</g>';
    return out;
  }

  function atomSnowflake(s, cx, cy, r, color, opacity) {
    var out = '<g transform="translate(' + cx + ',' + cy + ')" stroke="' + color +
      '" stroke-width="' + Math.max(0.9, r * 0.15).toFixed(2) +
      '" stroke-linecap="round" fill="none" opacity="' + opacity + '">';
    for (var i = 0; i < 6; i++) {
      var a = (i / 6) * Math.PI * 2;
      var ex = Math.cos(a) * r, ey = Math.sin(a) * r;
      out += '<line x1="0" y1="0" x2="' + ex.toFixed(1) + '" y2="' + ey.toFixed(1) + '"/>';
      for (var k = 1; k <= 2; k++) {
        var bx = Math.cos(a) * r * (0.38 + 0.32 * k), by = Math.sin(a) * r * (0.38 + 0.32 * k);
        var bl = r * 0.3;
        out += '<line x1="' + bx.toFixed(1) + '" y1="' + by.toFixed(1) + '" x2="' +
          (bx + Math.cos(a + 0.95) * bl).toFixed(1) + '" y2="' + (by + Math.sin(a + 0.95) * bl).toFixed(1) + '"/>';
        out += '<line x1="' + bx.toFixed(1) + '" y1="' + by.toFixed(1) + '" x2="' +
          (bx + Math.cos(a - 0.95) * bl).toFixed(1) + '" y2="' + (by + Math.sin(a - 0.95) * bl).toFixed(1) + '"/>';
      }
    }
    out += '</g>';
    return out;
  }

  function sparkleGlyph(x, y, r) {
    return '<path d="M' + x + ' ' + (y - r) + ' Q' + (x + r * 0.18) + ' ' + (y - r * 0.18) + ' ' +
      (x + r) + ' ' + y + ' Q' + (x + r * 0.18) + ' ' + (y + r * 0.18) + ' ' + x + ' ' + (y + r) +
      ' Q' + (x - r * 0.18) + ' ' + (y + r * 0.18) + ' ' + (x - r) + ' ' + y +
      ' Q' + (x - r * 0.18) + ' ' + (y - r * 0.18) + ' ' + x + ' ' + (y - r) + ' Z" fill="#fff6dd" opacity=".9"/>';
  }

  /* ---------------- reusable ornament clusters --------------------------- */

  function clusterSVG(type) {
    var s;
    switch (type) {
      case 'sprig-bauble':
        s = new Svg(64, 92);
        s.add(atomSprig(s, 4, 18, 0.62, 26, 0));
        s.add(atomBauble(s, 42, 46, 11, 'red', 13));
        s.add(atomStar(s, 17, 74, 7.5, 0.3));
        s.add(sparkleGlyph(52, 16, 5));
        return s.out();
      case 'bells':
        s = new Svg(64, 92);
        s.add(atomBell(s, 22, 44, 0.92));
        s.add(atomBell(s, 46, 58, 0.72));
        s.add(atomSprig(s, 2, 14, 0.42, 40, 1));
        s.add(sparkleGlyph(10, 70, 5));
        return s.out();
      case 'wreath-small':
        s = new Svg(64, 92);
        s.add(atomWreath(s, 32, 42, 24));
        s.add(atomStar(s, 52, 82, 6.5, 0.2));
        s.add(sparkleGlyph(10, 14, 5));
        return s.out();
      case 'cane-star':
        s = new Svg(64, 92);
        s.add(atomCane(s, 18, 34, 1.05, -14));
        s.add(atomStar(s, 47, 26, 8.5, 0.1));
        s.add(atomBauble(s, 44, 68, 9, 'gold', 0));
        s.add(atomSprig(s, 2, 82, 0.5, -16, 2));
        return s.out();
      case 'baubles-trio':
        s = new Svg(64, 92);
        s.add(atomBauble(s, 16, 34, 10, 'gold', 10));
        s.add(atomBauble(s, 44, 52, 12, 'red', 8));
        s.add(atomBauble(s, 22, 74, 8.5, 'silver', 0));
        s.add(atomSprig(s, 6, 12, 0.44, 62, 1));
        return s.out();
      case 'gift-sprig':
        s = new Svg(64, 92);
        s.add(atomGift(s, 30, 58, 1.12));
        s.add(atomSprig(s, 4, 22, 0.55, 30, 0));
        s.add(atomStar(s, 52, 18, 7, 0.35));
        s.add(sparkleGlyph(12, 82, 5));
        return s.out();
      case 'tree-small':
        s = new Svg(64, 92);
        s.add(atomTree(s, 32, 50, 0.92));
        s.add(sparkleGlyph(52, 16, 5));
        s.add(sparkleGlyph(10, 76, 4));
        return s.out();
      default:
        s = new Svg(64, 92);
        s.add(atomBauble(s, 32, 46, 12, 'red', 12));
        return s.out();
    }
  }

  /* One segment of pine garland rope (swag), used along hero / top edges. */
  function garlandSVG(mirrored) {
    var s = new Svg(150, 54, 'xmas-bunch');
    var pts = [[0, 7], [25, 17], [50, 12], [80, 6], [105, 13], [130, 19], [150, 11]];
    var d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (var i = 1; i < pts.length; i++) d += ' L' + pts[i][0] + ' ' + pts[i][1];
    var inner = '';
    inner += '<path d="' + d + '" fill="none" stroke="' + C.greenDeep + '" stroke-width="3" stroke-linecap="round"/>';
    /* dense pine needles along the rope */
    var segLens = [];
    var total = 0;
    for (var j = 1; j < pts.length; j++) {
      var dx = pts[j][0] - pts[j - 1][0], dy = pts[j][1] - pts[j - 1][1];
      var L = Math.sqrt(dx * dx + dy * dy);
      segLens.push(L); total += L;
    }
    var walk = 0, seg = 0;
    for (var n = 0; n <= 34; n++) {
      var target = (n / 34) * total;
      while (seg < segLens.length - 1 && walk + segLens[seg] < target) { walk += segLens[seg]; seg++; }
      var t = segLens[seg] ? (target - walk) / segLens[seg] : 0;
      var ax = pts[seg][0] + (pts[seg + 1][0] - pts[seg][0]) * t;
      var ay = pts[seg][1] + (pts[seg + 1][1] - pts[seg][1]) * t;
      for (var sgn = -1; sgn <= 1; sgn += 2) {
        var ang = (sgn < 0 ? -70 : 80) + randBetween(-14, 14);
        var rad = ang * Math.PI / 180;
        var len = randBetween(5.5, 8.5);
        inner += '<line x1="' + ax.toFixed(1) + '" y1="' + ay.toFixed(1) + '" x2="' +
          (ax + Math.cos(rad) * len).toFixed(1) + '" y2="' + (ay + Math.sin(rad) * len).toFixed(1) +
          '" stroke="' + (n % 2 ? C.greenMid : C.greenLight) + '" stroke-width="2.1" stroke-linecap="round"/>';
      }
    }
    /* ornaments hanging from the rope */
    inner += atomBauble(s, 38, 36, 8, 'red', 10);
    inner += atomBauble(s, 92, 31, 6.6, 'gold', 8);
    inner += bowSVG(65, 15, 0.62, C.red);
    inner += sparkleGlyph(118, 30, 4.4);
    if (mirrored) {
      s.add('<g transform="translate(150,0) scale(-1,1)">' + inner + '</g>');
    } else {
      s.add(inner);
    }
    return s.out();
  }

  /* ---------------- DOM helpers ------------------------------------------ */
  function el(cls, html) {
    var d = document.createElement('div');
    if (cls) d.className = cls;
    if (html != null) d.innerHTML = html;
    return d;
  }
  function svgWrap(cls, svg, style) {
    var d = el(cls, svg);
    if (style) d.setAttribute('style', style);
    return d;
  }

  /* ---------------- FIXED VIEWPORT FRAME --------------------------------- */
  var frame = el('xmas-frame');
  frame.id = 'xmas-frame';
  frame.setAttribute('aria-hidden', 'true');

  /* 1. warm white fairy-light string along the very top page edge. It is
        anchored to the document top (not fixed) so it can never pass over
        content while the page scrolls. */
  (function topLights() {
    var row = el('xmas-top-string');
    row.setAttribute('aria-hidden', 'true');
    row.appendChild(el('xmas-wire'));
    var n = Math.max(9, Math.round(window.innerWidth / 64));
    for (var i = 0; i <= n; i++) {
      var b = el('xmas-bulb', '');
      b.setAttribute('style', 'left:' + (2 + (i / n) * 96).toFixed(2) + '%;animation-delay:' +
        (-(i * 0.47).toFixed(2)) + 's');
      row.appendChild(b);
    }
    document.body.appendChild(row);
  })();

  /* 2. vertical light strands just inside the left / right page edges */
  function strand(side) {
    var st = el('xmas-strand ' + side);
    for (var i = 0; i < 11; i++) {
      var b = el('xmas-bulb', '');
      b.setAttribute('style', 'top:' + (4 + i * 9).toFixed(1) + '%;animation-delay:' +
        (-(i * 0.61).toFixed(2)) + 's');
      st.appendChild(b);
    }
    frame.appendChild(st);
  }
  strand('l'); strand('r');

  /* 3. ornaments hanging from the top page edge (margins only) */
  var hangs = [
    { side: 'l', slot: 'h1', len: 66, art: 'bauble-gold' },
    { side: 'l', slot: 'h2', len: 118, art: 'bell', wide: true },
    { side: 'l', slot: 'h1', len: 208, art: 'bauble-red' },
    { side: 'r', slot: 'h1', len: 96, art: 'bauble-red' },
    { side: 'r', slot: 'h2', len: 58, art: 'star', wide: true },
    { side: 'r', slot: 'h1', len: 236, art: 'bauble-silver' }
  ];
  hangs.forEach(function (h, idx) {
    var d = el('xmas-hang ' + h.side + ' ' + h.slot + (h.wide ? ' xmas-wide' : '') +
      (h.len >= 150 ? ' soft' : ''));
    d.setAttribute('style', '--len:calc(' + h.len + 'px * var(--xmas-scale));animation-delay:' +
      (-(idx * 1.3).toFixed(2)) + 's');
    d.appendChild(el('xmas-thread'));
    var s;
    if (h.art === 'bell') {
      s = new Svg(48, 66); s.add(atomBell(s, 24, 34, 0.9));
      d.appendChild(svgWrap('xmas-hang-art', s.out(), 'width:calc(30px * var(--xmas-scale))'));
    } else if (h.art === 'star') {
      s = new Svg(44, 48); s.add(atomStar(s, 22, 26, 16, 0.1));
      d.appendChild(svgWrap('xmas-hang-art', s.out(), 'width:calc(26px * var(--xmas-scale))'));
    } else {
      var key = h.art.split('-')[1] || 'red';
      s = new Svg(40, 58); s.add(atomBauble(s, 20, 38, 15, key, 0));
      d.appendChild(svgWrap('xmas-hang-art', s.out(), 'width:calc(26px * var(--xmas-scale))'));
    }
    frame.appendChild(d);
  });

  /* 4. small fixed ornament clusters + sparkles along the side margins */
  frame.appendChild(svgWrap('xmas-fixed l', clusterSVG('baubles-trio'), 'top:56%'));
  frame.appendChild(svgWrap('xmas-fixed r', clusterSVG('bells'), 'top:30%'));
  frame.appendChild(svgWrap('xmas-fixed l', clusterSVG('gift-sprig'), 'bottom:calc(16px + 2vh)'));
  [
    { side: 'l', top: '20%' }, { side: 'r', top: '66%' },
    { side: 'l', top: '84%' }, { side: 'r', top: '10%' }
  ].forEach(function (sp, i) {
    var d = el('xmas-spark ' + sp.side, sparkleGlyph(12, 12, 8));
    d.setAttribute('style', 'top:' + sp.top + ';animation-delay:' + (-(i * 1.9).toFixed(2)) + 's');
    frame.appendChild(d);
  });

  /* 5. slowly falling snowflakes — outer edge lanes only */
  function snowLane(side) {
    var lane = el('xmas-snow ' + side);
    for (var i = 0; i < 9; i++) {
      var size = randBetween(6, 12);
      var fl = el('xmas-flake' + (i > 4 ? ' xmas-extra' : ''));
      var s = new Svg(24, 24);
      s.add(atomSnowflake(s, 12, 12, 10, i % 3 === 0 ? C.silverLight : '#ffffff', 0.85));
      fl.innerHTML = s.out();
      fl.setAttribute('style', 'left:' + randBetween(2, 82).toFixed(1) + '%;width:calc(' +
        size.toFixed(1) + 'px * var(--xmas-scale));--drift:' + randBetween(-14, 14).toFixed(1) +
        'px;animation-duration:' + randBetween(24, 46).toFixed(1) + 's;animation-delay:-' +
        randBetween(0, 40).toFixed(1) + 's');
      lane.appendChild(fl);
    }
    frame.appendChild(lane);
  }
  snowLane('l'); snowLane('r');

  document.body.appendChild(frame);

  /* ---------------- SECTION-EDGE DECORATIONS ----------------------------- */

  /* Festive light row along selected section edges (inside empty padding). */
  function lightRow(host, count, cls) {
    if (!host) return;
    var row = el('xmas-edge-lights ' + (cls || ''));
    for (var i = 0; i <= count; i++) {
      var b = el('xmas-bulb', '');
      b.setAttribute('style', 'left:' + (2 + (i / count) * 96).toFixed(2) + '%;animation-delay:' +
        (-(i * 0.53).toFixed(2)) + 's');
      row.appendChild(b);
    }
    host.appendChild(row);
  }
  lightRow(document.querySelector('.bulk'), 14);
  lightRow(document.querySelector('#reviews'), 22);
  lightRow(document.querySelector('footer'), 22);
  lightRow(document.querySelector('.shop-strip'), 20, 'xmas-extra');

  /* Hero: garland swags hanging along the hero's top edge, curling into the
     margins, with two ornaments dangling in the side margins. */
  (function heroGarland() {
    var hero = document.querySelector('.hero');
    if (!hero) return;
    var sl = el('xmas-swag sl');
    sl.appendChild(svgWrap('', garlandSVG(false), 'height:100%'));
    sl.appendChild(svgWrap('xmas-extra', garlandSVG(true), 'height:100%'));
    sl.appendChild(svgWrap('xmas-extra', garlandSVG(false), 'height:100%'));
    var sr = el('xmas-swag sr');
    sr.appendChild(svgWrap('', garlandSVG(true), 'height:100%'));
    sr.appendChild(svgWrap('xmas-extra', garlandSVG(false), 'height:100%'));
    sr.appendChild(svgWrap('xmas-extra', garlandSVG(true), 'height:100%'));
    hero.appendChild(sl);
    hero.appendChild(sr);

    var d1 = el('xmas-hang dl');
    d1.setAttribute('style', '--len:calc(74px * var(--xmas-scale));animation-delay:-2.2s');
    d1.appendChild(el('xmas-thread'));
    var s1 = new Svg(40, 58); s1.add(atomBauble(s1, 20, 38, 15, 'gold', 0));
    d1.appendChild(svgWrap('xmas-hang-art', s1.out()));
    hero.appendChild(d1);

    var d2 = el('xmas-hang dr');
    d2.setAttribute('style', '--len:calc(104px * var(--xmas-scale));animation-delay:-0.8s');
    d2.appendChild(el('xmas-thread'));
    var s2 = new Svg(40, 58); s2.add(atomBauble(s2, 20, 38, 15, 'red', 0));
    d2.appendChild(svgWrap('xmas-hang-art', s2.out()));
    hero.appendChild(d2);
  })();

  /* Reusable ornament clusters beside every section, strictly in the outer
     margins (see .xmas-edge in christmas.css). */
  var SECTION_DECOR = [
    {
      sel: '.benefits', items: [
        { side: 'l', top: '46%', art: 'sprig-bauble' },
        { side: 'r', top: '38%', art: 'star-sprig' }
      ]
    },
    {
      sel: '#collection', items: [
        { side: 'l', top: '12%', art: 'bells' },
        { side: 'r', top: '6%', art: 'wreath-small' },
        { side: 'l', top: '58%', art: 'baubles-trio', extra: true },
        { side: 'r', top: '64%', art: 'cane-star', extra: true }
      ]
    },
    {
      sel: '.bulk', items: [
        { side: 'l', top: '58%', art: 'gift-sprig' },
        { side: 'r', top: '16%', art: 'sprig-bauble' }
      ]
    },
    {
      sel: '#about', items: [
        { side: 'l', top: '34%', art: 'wreath-small' },
        { side: 'r', top: '14%', art: 'bells' }
      ]
    },
    {
      sel: '#reviews', bleed: true, items: [
        { side: 'l', top: '18%', art: 'cane-star' },
        { side: 'r', top: '66%', art: 'baubles-trio' }
      ]
    },
    {
      sel: '#contact', items: [
        { side: 'l', top: '62%', art: 'gift-sprig' },
        { side: 'r', top: '16%', art: 'wreath-small' }
      ]
    },
    {
      sel: 'footer', bleed: true, items: [
        { side: 'l', top: '26%', art: 'sprig-bauble' },
        { side: 'r', top: '10%', art: 'bells' }
      ]
    }
  ];
  SECTION_DECOR.forEach(function (sec) {
    var host = document.querySelector(sec.sel);
    if (!host) return;
    sec.items.forEach(function (item) {
      var art = item.art === 'star-sprig' ? 'tree-small' : item.art;
      var d = svgWrap('xmas-edge ' + item.side + (sec.bleed ? ' bleed' : '') +
        (item.extra ? ' xmas-extra' : ''), clusterSVG(art), 'top:' + item.top);
      host.appendChild(d);
    });
  });

  /* Product cards are intentionally left untouched — photos, headings and
     buttons must stay completely clear of decorations. */
})();
