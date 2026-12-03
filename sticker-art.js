// Original procedural artwork from Sticker's first prototype, commit 8ccbffa.
const PI = Math.PI;
const lerp = (a, b, t) => a + (b - a) * t;
export function rng(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function roundRect(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
export function spiral(c, cx, cy, rMax, turns, lw, color) {
  c.beginPath();
  const n = 120, tMax = turns * 2 * PI;
  for (let i = 0; i <= n; i++) {
    const t = i / n * tMax, r = rMax * (t / tMax);
    const x = cx + Math.cos(t) * r, y = cy + Math.sin(t) * r;
    i ? c.lineTo(x, y) : c.moveTo(x, y);
  }
  c.strokeStyle = color; c.lineWidth = lw; c.lineCap = 'round'; c.stroke();
}
function fitText(c, text, font, size, maxW) {
  c.font = `${size}px ${font}`;
  const w = c.measureText(text).width;
  if (w > maxW) c.font = `${size * maxW / w}px ${font}`;
}
const HEAVY = '"Archivo Black", Impact, sans-serif';
const SERIF = '"Instrument Serif", Georgia, serif';
const SANS = 'Inter, sans-serif';

export const stickerDefinitions = [
  {id: 'label', name: 'Fix it later', w: 2.5, h: .78, home: {x: -.5, y: -.28, r: .98},
    shape: (c, W, H) => roundRect(c, 0, 0, W, H, H * .16),
    draw(c, W, H) {
      const r = rng(3);
      c.fillStyle = '#fbfaf5'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#c7b5f3'; c.beginPath(); c.ellipse(W * .015, H * 1.02, H * .42, H * .5, 0, 0, 2 * PI); c.fill();
      c.save(); c.beginPath(); c.moveTo(W, 0); c.lineTo(W * .7, 0);
      for (let i = 1; i <= 16; i++) c.lineTo(lerp(W * .7, W * .86, i / 16) + (r() - .5) * H * .07, H * i / 16);
      c.lineTo(W, H); c.closePath(); c.fillStyle = '#3d86e0'; c.fill(); c.clip();
      c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 2;
      for (let x = W * .6; x < W * 1.2; x += H * .18) {
        c.beginPath(); c.moveTo(x, 0); c.lineTo(x - H * .6, H); c.stroke();
      }
      c.fillStyle = 'rgba(10,30,70,.55)'; c.font = `${H * .09}px ${SANS}`;
      ['25', '50', '75'].forEach((t, i) => c.fillText(t, W * (.83 + i * .05), H * (.75 - i * .18)));
      c.restore();
      c.fillStyle = '#c9a866'; c.beginPath(); c.moveTo(W * .31, 0); c.lineTo(W * .48, 0);
      for (let i = 1; i <= 8; i++) c.lineTo(lerp(W * .48, W * .32, i / 8), H * (.1 + r() * .07));
      c.closePath(); c.fill();
      c.fillStyle = '#1b1b1b'; c.font = `italic ${H * .2}px ${SERIF}`;
      ['Head of Fixing It', 'Later, Probably', 'Department'].forEach((t, i) => c.fillText(t, W * .07, H * (.38 + i * .2)));
    }},
  {id: 'tag', name: 'Ship it', w: .72, h: 1.55, home: {x: 1, y: -.5, r: 0},
    shape: (c, W, H) => roundRect(c, 0, 0, W, H, W * .14),
    draw(c, W, H) {
      c.fillStyle = '#3d86e0'; c.fillRect(0, 0, W, H);
      c.strokeStyle = '#0e2456'; c.lineWidth = W * .035;
      roundRect(c, W * .08, W * .08, W * .84, H - W * .16, W * .08); c.stroke();
      c.save(); c.translate(W / 2, H / 2); c.rotate(-PI / 2);
      c.fillStyle = '#0d1420'; c.textAlign = 'center'; c.textBaseline = 'middle';
      fitText(c, 'SHIP IT', HEAVY, W * .46, H * .78); c.fillText('SHIP IT', 0, W * .04);
      c.restore();
      c.fillStyle = '#fff'; c.font = `${W * .1}px ${SANS}`; c.textAlign = 'center';
      c.fillText('\u2605 2026 \u2605', W / 2, H * .085 + W * .08);
    }},
  {id: 'icon', name: 'Spiral', w: .66, h: .66, home: {x: .12, y: -1.3, r: .08},
    shape: (c, W, H) => roundRect(c, 0, 0, W, H, W * .24),
    draw(c, W, H) {
      c.fillStyle = '#2353c4'; c.fillRect(0, 0, W, H);
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#6aaeff'); g.addColorStop(1, '#2f6fe0');
      c.fillStyle = g; roundRect(c, W * .04, W * .03, W * .92, H * .86, W * .2); c.fill();
      spiral(c, W / 2, H * .46, W * .3, 2.3, W * .075, '#fff');
    }},
  {id: 'banner', name: 'LGTM', w: 2.6, h: .56, home: {x: 0, y: -1.97, r: 0},
    shape: (c, W, H) => roundRect(c, 0, 0, W, H, H * .22),
    draw(c, W, H) {
      const r = rng(11);
      c.fillStyle = '#fbfaf5'; c.fillRect(0, 0, W, H);
      c.save(); c.beginPath(); c.moveTo(0, 0); c.lineTo(W, 0);
      for (let i = 0; i <= 30; i++) c.lineTo(W * (1 - i / 30), H * (.47 + (r() - .5) * .09));
      c.closePath(); c.fillStyle = '#ffc51e'; c.fill(); c.clip();
      c.fillStyle = '#121212'; c.font = `${H * .72}px ${HEAVY}`; c.fillText('LGTM!! LGTM!!', W * .04, H * .66);
      c.restore();
      c.fillStyle = '#b8d432'; c.beginPath(); c.moveTo(W, 0); c.lineTo(W * .9, 0);
      c.bezierCurveTo(W * .86, H * .4, W * .9, H * .6, W * .84, H); c.lineTo(W, H); c.closePath(); c.fill();
      spiral(c, W * .935, H * .55, H * .2, 2, H * .06, '#1f2b0e');
      c.fillStyle = '#232323'; c.font = `600 ${H * .15}px ${SANS}`; c.textBaseline = 'middle';
      c.fillText('"looks good to me" - ship it, fix it later.', W * .04, H * .76);
    }},
  {id: 'dot', name: 'Nice', w: .7, h: .7, home: {x: .92, y: .72, r: -.25},
    shape: (c, W, H) => { c.beginPath(); c.arc(W / 2, H / 2, W / 2, 0, 2 * PI); },
    draw(c, W, H) {
      const g = c.createRadialGradient(W * .35, H * .3, 0, W / 2, H / 2, W * .6);
      g.addColorStop(0, '#b29bff'); g.addColorStop(1, '#7a55ea');
      c.fillStyle = g; c.fillRect(0, 0, W, H); c.fillStyle = '#fff'; c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -PI / 2 + i * PI / 5, rad = i % 2 ? W * .12 : W * .27;
        c.lineTo(W / 2 + Math.cos(a) * rad, H * .44 + Math.sin(a) * rad);
      }
      c.closePath(); c.fill();
      c.font = `${W * .14}px ${HEAVY}`; c.textAlign = 'center'; c.fillText('NICE', W / 2, H * .86);
    }}
];

export function drawSheet() {
  const SW = 3.3, SH = 4.7, PPU = 220;
  const cv = document.createElement('canvas'); cv.width = SW * PPU; cv.height = SH * PPU;
  const W = cv.width, H = cv.height, c = cv.getContext('2d');
  roundRect(c, 0, 0, W, H, 26); c.save(); c.clip();
  c.fillStyle = '#b5d6ef'; c.fillRect(0, 0, W, H);
  const r = rng(5); c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = r() * W, y = H * .25 + r() * H * .75, l = 8 + r() * 22, a = r() * PI;
    c.lineWidth = 1.5 + r() * 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
  }
  const HH = H * .245;
  c.fillStyle = '#a8c84a'; c.fillRect(0, 0, W, HH);
  c.strokeStyle = 'rgba(40,70,0,.22)'; c.lineWidth = 2;
  for (let x = 0; x < W; x += 24) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, HH); c.stroke(); }
  for (let y = 0; y < HH; y += 24) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  c.fillStyle = '#151515'; c.beginPath(); c.ellipse(W * .3, HH * .52, W * .23, HH * .27, -.06, 0, 2 * PI); c.fill();
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  fitText(c, 'STICKER', HEAVY, 46, W * .36); c.fillText('STICKER', W * .3, HH * .45);
  c.font = `20px ${HEAVY}`; c.fillText('\u2605 PACK \u2605', W * .3, HH * .66);
  c.fillStyle = '#121212'; c.textAlign = 'left';
  ['GOOD', 'STUFF', '2026'].forEach((t, i) => {
    fitText(c, t, HEAVY, 44, W * .3); c.fillText(t, W * .6, HH * (.27 + i * .25));
  });
  for (const d of stickerDefinitions) {
    const sw = d.w * PPU, sh = d.h * PPU;
    c.save(); c.translate((d.home.x + SW / 2) * PPU, (SH / 2 - d.home.y) * PPU);
    c.rotate(-d.home.r); c.translate(-sw / 2, -sh / 2);
    d.shape(c, sw, sh); c.fillStyle = '#ebe6d9'; c.fill(); c.clip();
    c.strokeStyle = 'rgba(80,70,50,.18)'; c.lineWidth = 6; d.shape(c, sw, sh); c.stroke(); c.restore();
  }
  c.restore();
  return cv;
}
