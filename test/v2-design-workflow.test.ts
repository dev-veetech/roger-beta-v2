import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import { sanitizeDesign } from '../src/v2/compile.js';
import { placeCards } from '../src/v2/cards.js';
import { directionById, directionText } from '../src/v2/directions.js';
import { V2_DESIGN_PROMPT, designBrief } from '../src/v2/design.js';

test('the visual vocabulary cannot override the planned hero and the design prompt offers an editorial list', () => {
  assert.match(directionText(directionById('corporate')!), /creative brief decides the actual hero composition, navigation, image scale/);
  assert.match(V2_DESIGN_PROMPT, /data-list-style="editorial"/);
  assert.match(V2_DESIGN_PROMPT, /photo-led hero gives its photo meaningful visual area/);
});

test('brand font evidence reaches the design brief as reference material', () => {
  const b = { identity: { name: { value: 'Example' }, category: { value: 'Bakery' } }, facts: {}, evidence: [], missing: [], photos: [], logoCandidate: { usable: false }, brandColours: [], brandFonts: [{ role: 'heading', family: 'Fraunces', source: 'website stylesheet' }], websiteUrl: { usable: false }, branchScope: { status: 'single' }, desiredAction: { id: 'call' }, placeId: '' } as never;
  assert.deepEqual(designBrief(b).brand_fonts_measured_on_website, [{ role: 'heading', family: 'Fraunces', source: 'website stylesheet' }]);
});

test('the sanitizer keeps an editorial list and Roger binds its verified items without replacing its layout', () => {
  const code = { html: '<main><ul class="offer-index" data-fact-list="services" data-list-style="editorial"><li>invented</li></ul></main>', css: '.offer-index li{border-bottom:1px solid currentColor}', fonts: [], idea: '' };
  const clean = sanitizeDesign(code);
  assert.match(clean.html, /data-list-style="editorial"/);
  const $ = load(clean.html, {}, false);
  const list = $('[data-fact-list="services"]');
  list.html('<li>Roof repair</li><li>Gutter work</li>');
  const fixes = placeCards($, { facts: { services: { usable: true, value: ['Roof repair', 'Gutter work'] } } } as never, 'https://example.test');
  assert.deepEqual(fixes, []);
  assert.match($.html(), /class="offer-index"[^>]*><li>Roof repair<\/li><li>Gutter work<\/li>/);
  assert.doesNotMatch($.html(), /v2-card/);
});
