// The design decision process: a creative brief made from evidence before any HTML (Roger checks its citations, photos,
// main action and direction), the plan in the design call, and a page held after review when it says nothing specific,
// shows an unrelated hero, leaves a section or the contact section empty, or sends visitors to the old website.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-v2-creative-'));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out'), ROGER_NO_LISTEN: '1' });
const { creativeProblems, creativeText, citable, creativeBrief, creativeDeps } = await import('../src/v2/creative.js');
const { reviewVerdict, reviewDeps } = await import('../src/v2/page-review.js');
const { designProblems, renderCheck } = await import('../src/v2/design-check.js');
const { directionsFor } = await import('../src/v2/directions.js');
const { screenshotsAvailable } = await import('../src/render/og.js');
const { CostLedger } = await import('../src/studio/concepts/ai.js');
const { visualLook, visualLookDeps } = await import('../src/v2/visual-look.js');
const { businessSpecificSelfTestProblem } = await import('../src/v2/builds.js');

const f = (value: unknown, usable = true) => ({ value, status: usable ? 'verified' : 'unknown', usable, sources: usable ? [{ type: 'website', ref: 'https://murkez.example/' }] : [] });
const brief = (o: { email?: boolean; phone?: boolean; desired?: string } = {}) => ({
  businessKey: 'place-x', placeId: 'ChIJx', identity: { name: f('Murkez'), category: f('Association / Organization'), status: 'verified', mapsUrl: null, confirmed: null },
  websiteUrl: f('https://murkez.example/'), branchScope: { status: 'single', locationId: null, address: null, otherLocations: 0, reason: '' },
  facts: { phone: f(o.phone ? '(555) 010-0000' : null, !!o.phone), email: f(o.email === false ? null : 'info@murkez.example', o.email !== false), address: f(null, false), city: f('Lahore'), orderUrl: f(null, false), menuUrl: f(null, false) },
  evidence: [{ id: 'e1', text: 'Business transformation powered by disciplined execution', source: { type: 'website', ref: 'https://murkez.example/' } }, { id: 'e2', text: 'Finance, technology, customer engagement and people', source: { type: 'website', ref: 'https://murkez.example/' } }],
  photos: [{ id: 'img_ok', cleared: true, shown: true, label: 'Team workshop', source: 'website' }, { id: 'img_no', cleared: false, shown: false, label: null, source: 'website' }],
  desiredAction: { id: o.desired ?? 'email', why: '' }, missing: [], logoCandidate: { usable: false, url: null, status: 'none', sources: [], note: '' }, brandColours: [],
}) as never;
const pool = directionsFor(false, false, true);
const plan = (o: Record<string, unknown> = {}) => ({
  offer: { text: 'Operational, finance and technology transformation for growing businesses', evidence: ['e1', 'e2'] },
  audience: { text: 'Owners and leadership teams of growing businesses', evidence: ['e1'] },
  proof: { text: '', evidence: [] },
  assets: { photos: [{ id: 'img_ok', shows: 'a workshop', use: 'supporting', why: 'their own session' }], logo: 'top left', ai_imagery: { use: false, why: 'a firm: no stand-in pictures' } },
  primary_action: { id: 'email', label: 'Email the team', why: 'the verified way to reach them' },
  missing: [{ what: 'client results or named clients', why: 'no proof in the evidence' }],
  concepts: [{ name: 'Typographic statement', headline: 'Finance, technology and operations, transformed', first_screen: 'Headline, offer line, email action', visual: 'type and the logo', fits_brief: 'says the offer' }, { name: 'Workshop photo', headline: 'Transformation, run by operators', first_screen: 'photo beside words', visual: 'img_ok', fits_brief: 'shows them at work' }],
  chosen: { index: 0, reason: 'The offer is the message; there is no hero-worthy photo' },
  direction: { id: 'swiss', reason: 'a strict grid suits a disciplined consultancy' },
  ...o,
});

test('a creative brief must cite real evidence, list only cleared photos, lead with a verified action (never the old website) and choose an offered direction', () => {
  assert.deepEqual(creativeProblems(plan() as never, brief(), pool), []);
  assert.ok(citable(brief()).has('e1') && citable(brief()).has('email') && !citable(brief()).has('address'));
  const bad = creativeProblems(plan({
    offer: { text: 'Award-winning consultancy', evidence: ['e9'] }, proof: { text: '20 years and 300 clients', evidence: [] },
    assets: { photos: [{ id: 'img_no', shows: 'x', use: 'hero', why: 'x' }], logo: '', ai_imagery: { use: false, why: '' } },
    primary_action: { id: 'website', label: 'Visit our website', why: '' }, concepts: [plan().concepts[0]], chosen: { index: 2, reason: '' }, direction: { id: 'organic', reason: 'random' },
  }) as never, brief(), pool).join(' | ');
  for (const want of [/offer cites ids that are not in the brief \(e9\)/, /proof cites no evidence/, /not cleared in the brief \(img_no\)/, /primary_action is the current website/, /at least two hero concepts/, /chosen\.index 2/, /direction "organic" is not one of the directions offered/]) assert.match(bad, want);
  assert.match(creativeProblems(plan({ primary_action: { id: 'book', label: 'Book', why: '' } }) as never, brief(), pool).join(' '), /"book" is not one of the page's verified actions/);
});

test('the design call reads the plan: offer, audience, proof (or that there is none), assets, main action, missing evidence and the chosen concept', () => {
  const c = { ...plan(), at: '', model: 'm', via: 'fake', costUsd: 0, proof: null, assets: { photos: plan().assets.photos, logo: 'top left', aiImagery: { use: false, why: '' } }, primaryAction: plan().primary_action, problems: [],
    concepts: plan().concepts.map((x) => ({ name: x.name, headline: x.headline, firstScreen: x.first_screen, visual: x.visual, fitsBrief: x.fits_brief })) };
  const t = creativeText(c as never);
  for (const want of [/CREATIVE BRIEF/, /Offer: Operational, finance and technology transformation .* \[e1, e2\]/, /Proof: none in the evidence: the page makes no proof claim/, /Main action: email \("Email the team"\)/, /current website may appear as a secondary link only/, /Missing \(never fill these gaps with invented claims\): client results/, /CHOSEN HERO CONCEPT: "Typographic statement"/, /could fit any business in its category fails/]) assert.match(t, want);
  const seen = creativeText({ ...c, visualLook: { ids: ['img_ok'], observation: 'a tall cutout against cream; no scene for overlay text', by: 'Claude vision' } } as never);
  assert.match(seen, /What the cleared website pictures actually look like \(img_ok\): a tall cutout/);
});

test('visual look sees only cleared website images and never promotes labels to business facts', async () => {
  const old = { ...visualLookDeps };
  const loaded: string[] = [];
  try {
    visualLookDeps.enabled = () => true;
    visualLookDeps.image = async (url) => { loaded.push(url); return sharp({ create: { width: 10, height: 10, channels: 3, background: '#be9682' } }).png().toBuffer(); };
    visualLookDeps.vision = async (o) => { assert.equal(o.images.length, 1); assert.match(o.prompt, /img_ok/); assert.match(o.prompt, /Do not infer a location/); return { data: { observation: 'img_ok is a close crop with little space for type' }, ms: 1 } as never; };
    const b = brief() as any;
    b.photos = [{ ...b.photos[0], url: 'https://example.com/ok.png', width: 800, height: 600 }, { ...b.photos[1], url: 'https://example.com/held.png' }, { id: 'gph_1', source: 'google', url: 'https://example.com/google.png', shown: true, cleared: true }];
    assert.deepEqual(await visualLook(b), { ids: ['img_ok'], observation: 'img_ok is a close crop with little space for type', by: 'Claude vision' });
    assert.deepEqual(loaded, ['https://example.com/ok.png']);
    assert.equal(await visualLook(b, new Set(['img_ok'])), undefined, 'a previously avoided article thumbnail is not sent for visual scoring');
  } finally { Object.assign(visualLookDeps, old); }
});

test('a redesign cannot promote a previously avoided picture, and a page cannot use an avoided picture in any section', () => {
  const excluded = new Set(['img_ok']);
  assert.match(creativeProblems(plan() as never, brief(), pool, excluded).join(' '), /previously excluded photos.*img_ok/);
  const safe = plan({ assets: { ...plan().assets, photos: [{ id: 'img_ok', shows: 'article image', use: 'avoid', why: 'not the firm\'s work' }] } });
  assert.deepEqual(creativeProblems(safe as never, brief(), pool, excluded), []);
  const creative = { assets: { photos: [{ id: 'img_ok', use: 'avoid' }] } } as never;
  const code = { idea: '', fonts: [], css: '', headline: 'Finance transformation', html: '<header><span data-fact="name">Murkez</span></header><main><h1>Finance transformation</h1><a data-action="email" data-primary>Email</a><section><h2>Practice</h2><img data-photo="img_ok" alt="bridge"></section></main>' } as never;
  assert.match(designProblems(code, brief(), { creative }).blocking.join(' '), /marked avoid.*every section/);
});

test('an unnamed certification on a business website needs attribution', () => {
  const b = brief() as any;
  b.evidence.push({ id: 'e3', text: 'Certified to Global Standards', source: { type: 'website', ref: 'https://murkez.example/' } });
  const code = (line: string) => ({ idea: '', fonts: [], css: '', headline: 'Finance transformation', html: `<header><span data-fact="name">Murkez</span></header><main><h1>Finance transformation</h1><a data-action="email" data-primary>Email</a><p data-claim="e3">${line}</p></main>` });
  assert.match(designProblems(code('Certified to global standards.'), b).blocking.join(' '), /Unspecified certification/);
  assert.doesNotMatch(designProblems(code('Murkez states on its website that it is certified to global standards.'), b).blocking.join(' '), /Unspecified certification/);
  assert.doesNotMatch(designProblems(code('Murkez describes itself as "Certified to Global Standards."'), b).blocking.join(' '), /Unspecified certification/);
});

test('the self-test ignores only design-specific avoid rules, not broken image routes', () => {
  assert.equal(businessSpecificSelfTestProblem('Photo "img_ok" was marked avoid in the creative brief: remove it from every section.'), true);
  assert.equal(businessSpecificSelfTestProblem('at 390px: a cleared photo did not load through Roger\'s image path'), false);
});

test('a plan Claude cannot get right is corrected once, then dropped (the caller falls back); a good one is kept with what was rejected first', async () => {
  const answers = [plan({ primary_action: { id: 'website', label: 'Visit', why: '' } }), plan()];
  let i = 0;
  const transport = { via: 'fake' as const, model: 'claude-opus-5-5', async call() { return { data: answers[Math.min(i++, 1)], usage: { via: 'fake' as const, model: 'claude-opus-5-5', inputTokens: 100, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.01, costBasis: 'reported' as const } }; } };
  const c = await creativeBrief(brief(), { transport: transport as never, ledger: new CostLedger(2, 'test_creative_1'), pool, kind: 'professional' });
  assert.ok(c && c.primaryAction.id === 'email' && c.proof === null && c.direction.id === 'swiss');
  assert.match(c!.problems.join(' '), /current website/);
  i = 0; answers[1] = answers[0];
  const none = await creativeBrief(brief({ phone: true }), { transport: transport as never, ledger: new CostLedger(2, 'test_creative_2'), pool, kind: 'professional' });
  assert.equal(none, null);
  assert.equal(creativeDeps.enabled(), false, 'off in tests: the design tests answer design calls in order');
  assert.equal(reviewDeps.enabled(), false);
});

test("the old website is never the page's main action: held when it is the only action, and when the design leads with it", () => {
  const code = (action: string) => ({ idea: '', fonts: [], css: '', headline: 'x', html: `<header><a data-fact="name">x</a></header><main><section><h1>Transformation for growing businesses</h1><a data-action="${action}" data-primary>Go</a></section></main>` });
  assert.match(designProblems(code('website') as never, brief({ email: false, desired: 'website' })).blocking.join(' '), /main action would be visiting the business's current website/);
  assert.match(designProblems(code('website') as never, brief()).blocking.join(' '), /main action sends visitors to the old website/);
  assert.doesNotMatch(designProblems(code('email') as never, brief()).blocking.join(' '), /old website|current website/);
});

test('the review holds a generic headline, an unrelated hero, an empty section or contact section, and the old website as main action; other findings are notes', () => {
  const ok = { headline: { text: 'Finance and technology transformation', specific: true, why: '' }, hero: { image: false, relevant: true, why: '' }, sections: [{ heading: 'Expertise', empty: false, useful: true, why: '' }], contact: { present: true, has_details: true, why: '' }, action: { label: 'Email the team', clear: true, old_website: false, why: '' } };
  assert.deepEqual(reviewVerdict(ok), { blocking: [], notes: [] });
  const bad = reviewVerdict({ headline: { text: 'The expertise behind business transformation', specific: false, why: 'fits any consultancy' }, hero: { image: true, relevant: false, why: 'a bridge in a canyon' }, sections: [{ heading: 'Proven in practice', empty: true, useful: false, why: 'blank tiles' }, { heading: 'Careers', empty: false, useful: false, why: 'job ads' }], contact: { present: true, has_details: false, why: 'a heading only' }, action: { label: 'Visit murkez.com', clear: true, old_website: true, why: 'links to the current site' } });
  assert.equal(bad.blocking.length, 4 + 0 + 1 - 1 + 1, bad.blocking.join(' | '));
  for (const want of [/headline .* is generic/, /unrelated to this business \(a bridge/, /section "Proven in practice" is empty/, /contact section has no way to get in touch/, /sends visitors to the old website/]) assert.match(bad.blocking.join(' '), want);
  assert.match(bad.notes.join(' '), /"Careers" adds little/);
  const severe = reviewVerdict({ ...ok, composition: { severe: true, why: 'planned lead cake is a tiny thumbnail on desktop', fix: 'enlarge the cake frame beside the headline' } });
  assert.match(severe.blocking.join(' '), /first-screen composition fails.*enlarge the cake frame/);
});

test('rendered: a section with a heading and nothing under it, and a contact section with no way to get in touch, block the page', { skip: !screenshotsAvailable() }, async () => {
  const html = `<!doctype html><html><head><style>body{font:16px sans-serif}section{padding:20px;min-height:40px}</style></head><body><header><img data-logo alt="" src="data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#123"/></svg>').toString('base64')}"><span data-fact="name">Murkez</span></header><main>
    <section><h1>Finance and technology transformation</h1><a data-action="email" data-primary href="mailto:info@murkez.example">Email the team</a></section>
    <section><h2>Proven in practice</h2><div></div><div></div></section>
    <section id="contact"><h2>Start a conversation</h2><p>We would love to hear from you about your plans.</p></section>
    <section><h2>Expertise</h2><p>Finance, technology, customer engagement and people for growing businesses.</p></section></main></body></html>`;
  const r = await renderCheck(html, brief());
  const p = r.widths.flatMap((w) => w.problems).join(' | ');
  assert.match(p, /the section "Proven in practice" is empty/);
  assert.match(p, /the contact section "Start a conversation" has no way to get in touch/);
  assert.doesNotMatch(p, /"Expertise"/);
});
