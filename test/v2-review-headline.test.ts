// The screenshot review judges a hero headline together with its directly attached subline. Murkez v11 (30 Nov 2026)
// leads with a differentiator ("Built by operators who have integrated acquisitions and scaled operations") and names its
// practices in the line right under it; two identical reviews disagreed on whether that headline was "generic". Read
// together with its subline the hero names the offer, so a "generic" verdict there is a staff note, not a hold. A
// headline whose subline names nothing is still held, and job adverts never count as the offer.
import test from 'node:test';
import assert from 'node:assert/strict';

const { heroLines, offerTerms, namedOffer, reviewVerdict } = await import('../src/v2/page-review.js');

// Murkez v11's hero, as Claude wrote it (Roger's bindings kept)
const MURKEZ_HERO = `<section class="hero" id="top" data-motion="hero"><svg class="chevron" viewBox="0 0 400 600" aria-hidden="true"><polygon points="40,0 170,0 360,300 170,600 40,600 230,300"></polygon></svg><div class="wrap hero-grid"><p class="label hero-label">Operators, not advisers</p><h1 data-claim="e7">Built by operators who have integrated acquisitions and scaled operations</h1><p class="sub" data-claim="e12 e14 e15 e17 e18">Practices in finance, cybersecurity, software development, data, AI &amp; intelligent automation, and people &amp; HR.</p><div class="hero-act"><a class="btn" data-action="email" data-primary="">Email Murkez</a><p class="quiet" data-claim="e7">“Decades of experience leading businesses” — Murkez</p></div></div></section>`;
const web = (ref: string) => ({ type: 'website' as const, ref });
// Murkez's saved evidence: its eight practices from the home page, and one job advert
const EVIDENCE = [
  ...['Business Operations', 'Finance', 'Technology', 'Cybersecurity', 'Software Development', 'Customer Engagement', 'Data, AI &Intelligent Automation', 'People & HR'].map((text, i) => ({ id: `e${11 + i}`, text, source: web('https://www.murkez.com/') })),
  { id: 'e4', text: 'Minimum 10 years of experience in FP&A, corporate finance, or related fields.', source: web('https://murkez.com/careers/finance-manager-chartered-accountant/') },
];
const brief = { evidence: EVIDENCE, facts: {} } as never;
const plan = { offer: { text: 'Operational support across eight practices', evidence: ['e11', 'e12', 'e13', 'e14', 'e15', 'e16', 'e17', 'e18', 'e4'] } } as never;
const review = (specific: boolean) => ({
  headline: { text: 'Built by operators who have integrated acquisitions and scaled operations', specific, why: 'states credentials, not what Murkez offers' },
  hero: { image: false, relevant: true, why: '' }, sections: [], contact: { present: true, has_details: true, why: '' },
  action: { label: 'Email Murkez', clear: true, old_website: false, why: '' }, composition: { severe: false, why: '', fix: '' },
});

test("Roger reads Murkez's headline and the subline directly under it (not the label above, not the action below)", () => {
  assert.deepEqual(heroLines(MURKEZ_HERO), {
    headline: 'Built by operators who have integrated acquisitions and scaled operations',
    subline: 'Practices in finance, cybersecurity, software development, data, AI & intelligent automation, and people & HR.',
  });
  // a headline followed straight by its action has no attached subline
  assert.equal(heroLines('<section><h1>Built by operators</h1><a data-action="email" data-primary>Email</a><p>later text</p></section>')!.subline, '');
});

test("the offer is the plan's cited offer names, never a job advert; Murkez's subline names five of its eight practices", () => {
  const terms = offerTerms(brief, plan);
  assert.ok(!terms.some((t) => /FP&A|years of experience/.test(t)), 'a job advert is not the offer');
  assert.deepEqual(namedOffer(heroLines(MURKEZ_HERO)!, terms), ['Finance', 'Cybersecurity', 'Software Development', 'Data, AI &Intelligent Automation', 'People & HR']);
});

test('a "generic" verdict on a positioning headline whose attached subline names the offer is a note, not a hold; with no offer in either line it is held', () => {
  const hero = heroLines(MURKEZ_HERO)!, offer = offerTerms(brief, plan);
  const together = reviewVerdict(review(false), { hero, offer });
  assert.deepEqual(together.blocking, []);
  assert.match(together.notes.join(' '), /with its attached subline .* the hero names the offer \(Finance, Cybersecurity, Software Development/);
  // the same headline over a subline that names nothing the business offers
  const vague = reviewVerdict(review(false), { hero: { headline: hero.headline, subline: 'A trusted partner for growth.' }, offer });
  assert.match(vague.blocking.join(' '), /headline "Built by operators.*" is generic/);
  // no hero lines read (or a reviewer who already found it specific): unchanged behaviour
  assert.match(reviewVerdict(review(false)).blocking.join(' '), /is generic/);
  assert.deepEqual(reviewVerdict(review(true), { hero, offer }), { blocking: [], notes: [] });
});
