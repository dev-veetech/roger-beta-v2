// The rendered check scrolls each Google photo credit into view before testing what covers it. A page that sets
// scroll-behavior: smooth (Domino's, MM Alam Road, beta 30 Nov 2026) made every scroll animate, so every credit below the
// first screen was measured where it was before the scroll and reported "cut off or covered", holding a page whose credits
// were all visible. The measuring browser now scrolls instantly; a credit that really is covered is still caught.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-v2-scroll-'));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out'), ROGER_NO_LISTEN: '1' });
const { renderCheck } = await import('../src/v2/design-check.js');
const { screenshotsAvailable } = await import('../src/render/og.js');

const f = (value: unknown, usable = true) => ({ value, status: usable ? 'verified' : 'unknown', usable, sources: usable ? [{ type: 'google', ref: 'google' }] : [] });
const brief = {
  businessKey: 'place-x', placeId: 'ChIJx', identity: { name: f("Domino's Pizza"), category: f('Pizza restaurant'), status: 'verified', mapsUrl: 'https://maps.google.com/?cid=1', confirmed: null },
  websiteUrl: f(null, false), branchScope: { status: 'single', locationId: null, address: null, otherLocations: 0, reason: '' },
  facts: { phone: f('(555) 010-0200'), email: f(null, false), address: f(null, false), city: f('Lahore'), orderUrl: f(null, false), menuUrl: f(null, false) },
  evidence: [], photos: [], desiredAction: { id: 'call', why: '' }, missing: [], logoCandidate: { usable: false, url: null, status: 'none', sources: [], note: '' }, brandColours: [],
} as never;
const svg = (c: string) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="${c}"/></svg>`).toString('base64')}`;
// a bento of rounded photo tiles far below the first screen, each with Roger's credit in its corner
const tile = (i: number, extra = '') => `<figure class="tile"><img data-gphoto src="${svg('#c0392b')}" alt="Pizza ${i}"><span class="gcredit">Photo: Someone ${i} · Google Maps</span>${extra}</figure>`;
const page = (style: string, body: string) => `<!doctype html><html><head><style>
  html{scroll-behavior:smooth} body{margin:0;font:16px Arial} ${style}
  header{padding:16px} .spacer{height:2400px;background:#eee}
  .tile{position:relative;margin:24px;border-radius:24px;overflow:hidden;width:600px;max-width:calc(100% - 48px)}
  .tile img{display:block;width:100%;height:auto}
  .gcredit{position:absolute;right:8px;bottom:8px;z-index:3;background:rgba(0,0,0,.6);color:#fff;font-size:12px;padding:2px 6px;border-radius:4px}
</style></head><body><header><img data-logo alt="" src="${svg('#123')}" width="120" height="40"><span data-fact="name">Domino's</span>
  <a data-action="call" data-primary href="tel:+15550100200">Call</a></header><main><h1>Domino's on MM Alam Road</h1><div class="spacer"></div>${body}</main></body></html>`;

test('credits below the first screen of a smooth-scrolling page are measured where they really are', { skip: !screenshotsAvailable() }, async () => {
  const r = await renderCheck(page('', [1, 2, 3].map((i) => tile(i)).join('')), brief);
  for (const w of r.widths) {
    assert.deepEqual((w.metrics as { hiddenCredits?: string[] }).hiddenCredits, [], `at ${w.width}px`);
    assert.ok(!w.problems.some((p) => /photo credit/.test(p)), w.problems.join(' | '));
  }
});

test('a credit really covered by another element is still caught on a smooth-scrolling page', { skip: !screenshotsAvailable() }, async () => {
  const cover = '<div style="position:absolute;inset:auto 0 0 0;height:60px;background:#fff;z-index:5"></div>';
  const r = await renderCheck(page('', tile(1) + tile(2, cover)), brief);
  for (const w of r.widths) {
    assert.deepEqual((w.metrics as { hiddenCredits?: string[] }).hiddenCredits, ['Photo: Someone 2 · Google Maps'], `at ${w.width}px`);
    assert.ok(w.problems.some((p) => /1 Google photo credit\(s\) are cut off or covered/.test(p)));
  }
});
