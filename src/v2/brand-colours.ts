/**
 * The business's own brand colours as a rule for its page. A business that already has a brand (colours in its logo,
 * or colours measured on its website) keeps them: the page's main and accent colours come from them, and the design
 * direction only decides how colour is used (how much, light or dark ground, contrast), never which hues. A page whose
 * CSS uses none of them is held by the check and gets its one repair.
 */
import { oklchToRgb, parseColor, rgbToOklch, toHex, type RGB } from '../color/oklch.js';
import type { V2Brief } from './types.js';

const lab = (hex: string) => {
  const rgb = parseColor(hex);
  if (!rgb) return undefined;
  const { l, c, h } = rgbToOklch(rgb);
  return { l, c, a: c * Math.cos((h * Math.PI) / 180), b: c * Math.sin((h * Math.PI) / 180) };
};
/** the distance between two colours in OKLab (about 0.02 is just visible; 0.1 is a clearly different colour) */
export const colourDistance = (x: string, y: string) => {
  const p = lab(x), q = lab(y);
  return p && q ? Math.hypot(p.l - q.l, p.a - q.a, p.b - q.b) : Infinity;
};
/** a colour with a hue of its own (not white, black or a grey) */
export const isChromatic = (hex: string, min = 0.045) => (lab(hex)?.c ?? 0) >= min;

/** the brand's colours, strongest first: the logo's own colours (when Roger holds a checked copy), then those measured on
 *  the website; greys, white and black left out (any page may use neutrals); at most four, none two alike */
export function brandPalette(b: Pick<V2Brief, 'logoCandidate' | 'brandColours'>): string[] {
  const logo = b.logoCandidate.usable ? b.logoCandidate.image?.colours ?? [] : [];
  const out: string[] = [];
  for (const h of [...logo, ...(b.brandColours ?? [])]) {
    const hex = parseColor(h) ? toHex(parseColor(h)!) : undefined;
    if (hex && isChromatic(hex) && !out.some((o) => colourDistance(o, hex) < 0.08)) out.push(hex);
  }
  return out.slice(0, 4);
}

/** the rule as the design call reads it (none when the business has no brand colours) */
export function brandColourText(b: Pick<V2Brief, 'logoCandidate' | 'brandColours'>): string | undefined {
  const p = brandPalette(b);
  if (!p.length) return undefined;
  return `BRAND COLOURS (a rule: it overrides the design direction's palette): this business already has brand colours: ${p.join(', ')} (from its logo and its website, strongest first). Build the page's palette from them: the first is the page's main colour (the ground of the hero or of the main colour blocks, or the colour of the headline and main action on a light ground), and the accents and action colours come from the others or from lighter and darker tints of them. Neutrals (white, off-white, near-black, greys) may be added freely. Never bring in another hue as a main or accent colour. Where the design direction names colours (an earthy palette, warm paper, a glowing accent, a deep blue ground), keep its approach to colour (how much, light or dark, the contrast) but use these hues.`;
}

const num = (v: string, scale = 1) => (v.endsWith('%') ? (parseFloat(v) / 100) * scale : parseFloat(v));
/** one CSS colour as RGB: hex and rgb() as parseColor reads them, plus hsl() and oklch() (mostly transparent: none) */
export function cssColour(v: string): RGB | null {
  const s = v.trim().toLowerCase();
  const f = s.match(/^(hsla?|oklch)\(\s*([^)]*)\)$/);
  if (!f) return parseColor(s);
  const [a, b, c, alpha] = f[2].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean);
  if (c === undefined) return null;
  if (alpha !== undefined && num(alpha) < 0.5) return null;
  if (f[1] === 'oklch') {
    const rgb = oklchToRgb({ l: num(a), c: num(b, 0.4), h: parseFloat(c) || 0 });
    return rgb.map((x) => Math.max(0, Math.min(255, Math.round(x)))) as RGB;
  }
  const h = ((parseFloat(a) % 360) + 360) % 360, sat = num(b.endsWith('%') ? b : `${b}%`), lig = num(c.endsWith('%') ? c : `${c}%`);
  const k = (n: number) => (n + h / 30) % 12, q = sat * Math.min(lig, 1 - lig);
  const ch = (n: number) => Math.round(255 * (lig - q * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return [ch(0), ch(8), ch(4)];
}

/** every colour written in a page's CSS */
function cssColours(css: string): string[] {
  const out = new Set<string>();
  for (const m of css.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\)/gi)) { const rgb = cssColour(m[0]); if (rgb) out.add(toHex(rgb)); }
  return [...out];
}

/** whether the page's CSS uses the brand's colours: at least one brand colour (or a close tint of it), and how many other
 *  hues it brings in */
export function brandColourUse(css: string, b: Pick<V2Brief, 'logoCandidate' | 'brandColours'>): { palette: string[]; used: string[]; offBrand: string[] } | null {
  const palette = brandPalette(b);
  if (!palette.length) return null;
  const colours = cssColours(css).filter((c) => isChromatic(c, 0.06));
  const used = palette.filter((p) => colours.some((c) => colourDistance(c, p) < 0.12));
  const offBrand = colours.filter((c) => palette.every((p) => colourDistance(c, p) >= 0.18));
  return { palette, used, offBrand };
}
