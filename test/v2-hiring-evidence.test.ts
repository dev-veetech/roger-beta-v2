// Career listings are hiring evidence, not business evidence. Murkez's saved research (its own website, 30 Nov 2026) holds
// job adverts beside its home page; a page made from it turned a Finance Manager advert into "Senior finance bench" and two
// role requirements into "Sectors in view". The creative brief may not rest its offer, audience or proof on a job advert,
// and a page may cite one only to describe the role, in a careers or hiring section.
import test from 'node:test';
import assert from 'node:assert/strict';

const { isHiringEvidence, hiringIds } = await import('../src/v2/hiring.js');
const { creativeProblems } = await import('../src/v2/creative.js');
const { designProblems } = await import('../src/v2/design-check.js');
const { designBrief } = await import('../src/v2/design.js');
const { directionsFor } = await import('../src/v2/directions.js');

// Murkez's saved evidence, as its research recorded it
const web = (ref: string) => ({ type: 'website' as const, ref });
const EVIDENCE = [
  { id: 'e1', text: 'About the Role: Murkez Technologies is looking for a Cash Officer to support cash management for a US based client. The main focus of this role is day-to-day cash management: tracking, reconciling, and reporting cash across all stores. The Cash Officer will also support basic forecasting and help improve processes that reduce cash losses.', source: web('https://murkez.com/careers/cash-officer-banking-industry/') },
  { id: 'e2', text: '3+ years as a Business Analyst (required)', source: web('https://murkez.com/careers/business-analyst-insurance/') },
  { id: 'e3', text: '1–3 years of experience in cash management or treasury.', source: web('https://murkez.com/careers/cash-officer-banking-industry/') },
  { id: 'e4', text: 'Minimum 10 years of experience in FP&A, corporate finance, or related fields.', source: web('https://murkez.com/careers/finance-manager-chartered-accountant/') },
  { id: 'e7', text: 'Why Murkez: Murkez was built by operators with decades of experience leading businesses, integrating acquisitions, and scaling operations.', source: web('https://www.murkez.com/') },
  { id: 'e9', text: 'Certified to Global Standards', source: web('https://www.murkez.com/') },
  { id: 'e11', text: 'Business Operations', source: web('https://www.murkez.com/') },
  { id: 'e12', text: 'Finance', source: web('https://www.murkez.com/') },
  { id: 'e18', text: 'People & HR', source: web('https://www.murkez.com/') },
];
const f = (value: unknown, usable = true) => ({ value, status: usable ? 'verified' : 'unknown', usable, sources: usable ? [web('https://www.murkez.com/')] : [] });
const murkez = () => ({
  businessKey: 'place-x', placeId: 'ChIJx', identity: { name: f('Murkez'), category: f('Association / Organization'), status: 'verified', mapsUrl: null, confirmed: null },
  websiteUrl: f('https://www.murkez.com/'), branchScope: { status: 'single', locationId: null, address: null, otherLocations: 0, reason: '' },
  facts: { phone: f(null, false), email: f('info@murkez.example'), address: f(null, false), city: f(null, false), orderUrl: f(null, false), menuUrl: f(null, false) },
  evidence: EVIDENCE, photos: [], desiredAction: { id: 'email', why: '' }, missing: [], logoCandidate: { usable: false, url: null, status: 'none', sources: [], note: '' }, brandColours: [],
}) as never;

test("Murkez's career pages are hiring evidence; its home page is not", () => {
  assert.deepEqual([...hiringIds(murkez())].sort(), ['e1', 'e2', 'e3', 'e4']);
  assert.equal(isHiringEvidence({ source: web('https://www.murkez.com/') }), false);
  assert.equal(isHiringEvidence({ source: web('https://example.com/jobs/plumber-apprentice') }), true);
  assert.equal(isHiringEvidence({ source: web('https://example.com/work-with-us') }), false, 'a client enquiry page is not a careers page');
  // the design call is told which lines are job adverts
  const seen = (designBrief(murkez()).evidence as { id: string; hiring_only?: boolean }[]);
  assert.deepEqual(seen.filter((e) => e.hiring_only).map((e) => e.id), ['e1', 'e2', 'e3', 'e4']);
});

test('a creative brief may not rest its offer, audience or proof on a job advert', () => {
  const pool = directionsFor(false, false, true);
  const plan = (o: Record<string, unknown> = {}) => ({
    offer: { text: 'Business operations, finance and people & HR practices', evidence: ['e11', 'e12', 'e18'] },
    audience: { text: 'Businesses integrating acquisitions and scaling operations', evidence: ['e7'] },
    proof: { text: 'Built by operators with decades of experience leading businesses', evidence: ['e7'] },
    assets: { photos: [], logo: 'top left', ai_imagery: { use: false, why: 'a firm' } },
    primary_action: { id: 'email', label: 'Email Murkez', why: 'the verified contact' },
    missing: [], concepts: [{ name: 'A', headline: 'Operations, finance and HR', first_screen: 'x', visual: 'type', fits_brief: 'x' }, { name: 'B', headline: 'Built by operators', first_screen: 'x', visual: 'type', fits_brief: 'x' }],
    chosen: { index: 0, reason: 'x' }, direction: { id: pool[0].id, reason: 'x' }, ...o,
  });
  assert.deepEqual(creativeProblems(plan() as never, murkez(), pool), []);
  const bad = creativeProblems(plan({
    audience: { text: 'Banking and insurance clients', evidence: ['e2', 'e3'] },
    proof: { text: 'A senior finance bench with 10+ years in FP&A', evidence: ['e4'] },
  }) as never, murkez(), pool).join(' | ');
  assert.match(bad, /audience cites job-advert evidence \(e2, e3\): career listings describe hiring requirements/);
  assert.match(bad, /proof cites job-advert evidence \(e4\)/);
});

test("the Murkez v10 cards built from job adverts are blocked; the same role described in a careers section is allowed", () => {
  const page = (body: string) => ({ idea: '', fonts: [], css: '', headline: 'Built by operators', html: `<header><span data-fact="name">Murkez</span></header><main><section><h1>Built by operators</h1><a data-action="email" data-primary>Email Murkez</a></section>${body}</main>` }) as never;
  // as saved in Murkez v10 ("Operator depth, in practice")
  const v10 = page(`<section id="why"><h2>Operator depth, in practice</h2><div class="facts">
    <div class="fact"><p class="label">Day-to-day finance</p><p data-claim="e1">For a US-based client, Murkez supports cash management across all stores: tracking, reconciling and reporting cash, with basic forecasting and process work to reduce cash losses.</p></div>
    <div class="fact"><p class="label">Senior finance bench</p><p data-claim="e4">Its Finance Manager role asks for a minimum of 10 years in FP&amp;A, corporate finance or related fields.</p></div>
    <div class="fact"><p class="label">Sectors in view</p><p data-claim="e2 e3">Its current roles point to work in banking and insurance, from business analysis to cash management and treasury.</p></div>
    <div class="fact"><p class="label">Standards</p><p data-claim="e9">Murkez describes itself as “Certified to Global Standards.”</p></div></div></section>`);
  const blocked = designProblems(v10, murkez()).blocking.filter((x) => /job-advert evidence/.test(x));
  assert.equal(blocked.length, 3, blocked.join(' | '));
  for (const want of [/US-based client.*\(e1\)/, /Finance Manager role.*\(e4\)/, /banking and insurance.*\(e2, e3\)/]) assert.ok(blocked.some((x) => want.test(x)), String(want));
  assert.ok(!designProblems(v10, murkez()).blocking.some((x) => /Certified to Global Standards.*job-advert/.test(x)), 'the home-page certification line is not hiring evidence');
  // a careers section may describe what a role requires
  const careers = page('<section id="careers"><h2>Careers at Murkez</h2><p data-claim="e4">The Finance Manager role asks for a minimum of 10 years of experience in FP&amp;A, corporate finance, or related fields.</p></section>');
  assert.deepEqual(designProblems(careers, murkez()).blocking.filter((x) => /job-advert evidence/.test(x)), []);
});
