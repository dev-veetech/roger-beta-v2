// The business's own brand on its V2 page: a logo drawn in the website's code (inline SVG) is found, a hero picture is
// never taken for the logo, WordPress's built-in palette is not a brand colour, a professional firm gets a fitting look,
// and the page must use the brand's colours (a page in other hues is held for its repair).
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';

const { logoCandidatesOf, colorsFromCss } = await import('../src/sources/website.js');
const { vetLogo } = await import('../src/v2/logo.js');
const Dir = await import('../src/v2/directions.js');
const { isPro } = await import('../src/v2/design.js');
const BC = await import('../src/v2/brand-colours.js');

// a site like murkez.com: the logo is drawn in the nav (no image file), and the hero is marked up as a <header> holding a big graphic
const PAGE = `<html><head><link rel="icon" href="/favicon.ico"></head><body>
<nav class="site-nav"><a href="https://example.com/" class="site-nav__logo" aria-label="Example home">
<svg class="site-nav__logo-img" viewBox="0 0 400 100" aria-hidden="true"><path fill="#FFFFFF" d="M0 0h200v100H0z"/><polygon fill="#20428D" points="250,10 300,50 250,90"/><polygon fill="#00A8D9" points="300,10 350,50 300,90"/></svg></a>
<button class="menu"><svg viewBox="0 0 24 24"><path d="M3 6h18"/></svg></button></nav>
<header class="hero hero--home"><img src="/assets/hero-visual-convergence.svg" class="flux-svg" alt=""></header>
<svg class="sprite-logo"><use href="#logo"/></svg>
</body></html>`;

test('a logo drawn in the page (inline SVG) is found and checked like a downloaded one; a hero picture is never the logo', async () => {
  const c = logoCandidatesOf(load(PAGE), 'https://example.com/');
  assert.match(c[0].reason, /inline SVG/);
  assert.ok(c[0].url.startsWith('data:image/svg+xml;base64,'));
  assert.ok(!c.some((x) => /hero-visual/.test(x.url)), 'the hero graphic is not a logo candidate');
  assert.equal(c.filter((x) => x.url.startsWith('data:')).length, 1, 'a menu icon and a sprite reference are not logos');
  const svg = Buffer.from(c[0].url.split(',')[1], 'base64').toString();
  assert.match(svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /viewBox="0 0 400 100"/);
  assert.doesNotMatch(svg, /class=|aria-hidden/);
  const v = await vetLogo(c[0].url, Buffer.from(svg));
  assert.ok('image' in v, JSON.stringify(v));
  if ('image' in v) {
    assert.equal(v.image.shape, 'wide');
    assert.equal(v.image.colours?.length, 2, 'the logo\'s own hues, no white');
    for (const want of ['#20428d', '#00a8d9']) assert.ok(v.image.colours!.some((h) => BC.colourDistance(h, want) < 0.02), want);
  }
});

test('an inline SVG that runs or reaches out is cleaned; a <header> that is the site bar still gives its first image', () => {
  const c = logoCandidatesOf(load(`<header class="site-header"><img src="/img/mark.png"><svg id="brand-logo" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><rect width="10" height="10" fill="url(https://x.test/a)" style="fill:#123"/></svg></header>`), 'https://example.com/');
  assert.ok(c.some((x) => x.reason === 'first image in header' && x.url === 'https://example.com/img/mark.png'));
  assert.ok(!c.some((x) => x.url.startsWith('data:')), 'an SVG with a script is not taken');
  const ok = logoCandidatesOf(load(`<header class="site-header"><svg id="brand-logo" viewBox="0 0 10 10" onload="alert(1)"><rect width="10" height="10" fill="url(https://x.test/a)" style="fill:#123"/></svg></header>`), 'https://example.com/');
  const svg = Buffer.from(ok.find((x) => x.url.startsWith('data:'))!.url.split(',')[1], 'base64').toString();
  assert.doesNotMatch(svg, /onload|x\.test/);
});

test("WordPress's built-in palette is not a brand colour", () => {
  const m = new Map<string, number>();
  colorsFromCss(':root{--wp--preset--color--vivid-cyan-blue: #0693e3;--wp--preset--color--pale-pink:#f78da7;--wp--preset--gradient--x: linear-gradient(#abcdef,#fedcba);--brand-primary:#20428d}', m);
  assert.deepEqual([...m.keys()].map((k) => k.toLowerCase()), ['#20428d']);
});

const brief = (category: string, name: string, words: string[]) => ({ identity: { name: { value: name }, category: { value: category } }, evidence: words.map((text, i) => ({ id: `e${i}`, text })) }) as never;

test('a professional or technology firm gets a fitting look: never organic, illustrated, retro, poster, bento or luxury', () => {
  assert.equal(isPro(brief('Association / Organization', 'Murkez', ['Business transformation powered by disciplined execution', 'Finance and technology, customer engagement and cybersecurity for enterprise clients'])), true);
  assert.equal(isPro(brief('Software company', 'Acme', [])), true);
  assert.equal(isPro(brief('Hair salon', 'Hair Craft', ['Cuts, colour and styling for our clients'])), false);
  assert.equal(isPro(brief('Plumber', 'Radiant Plumbing', ['Plumbing solutions for homes and businesses', 'Data-driven, enterprise service'])), false, 'a trade stays a trade');
  const pool = Dir.directionsFor(false, false, true).map((d) => d.id).sort();
  assert.deepEqual(pool, ['blueprint', 'cinematic', 'corporate', 'editorial', 'swiss']);
  assert.ok(Array.from({ length: 200 }, () => Dir.pickDirection(false, false, undefined, true).id).every((id) => pool.includes(id)));
  assert.ok(!Dir.directionsFor(true, false).some((d) => d.id === 'blueprint'), 'food still never gets blueprint');
});

test("the page must use the business's brand colours: the rule is in the prompt, and a page in other hues is held", () => {
  const b = { logoCandidate: { usable: true, image: { colours: ['#20428d', '#00a8d9'] } }, brandColours: ['#0693e3', '#ffffff', '#1b1f4b'] } as never;
  assert.deepEqual(BC.brandPalette(b), ['#20428D', '#00A8D9', '#1B1F4B'], 'logo first; white and near duplicates left out');
  assert.match(BC.brandColourText(b)!, /BRAND COLOURS \(a rule: it overrides the design direction's palette\).*#20428D, #00A8D9/);
  const green = BC.brandColourUse(':root{--moss:#3d5a40;--clay:#a8693f;--cream:#f2ece0}', b)!;
  assert.deepEqual(green.used, []);
  assert.ok(green.offBrand.length >= 1, 'the clay is named as an off-brand hue');
  const navy = BC.brandColourUse(':root{--navy:hsl(222 63% 34%);--sky:oklch(0.68 0.14 228);--ink:#0b1020}', b)!;
  assert.ok(navy.used.length >= 1, 'hsl() and oklch() are read');
  assert.equal(BC.brandColourText({ logoCandidate: { usable: false }, brandColours: ['#ffffff', '#111111'] } as never), undefined, 'no hues: no rule');
});
