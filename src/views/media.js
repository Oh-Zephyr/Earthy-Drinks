// Built-in photography. The database keeps its simple values (a bottle path such as
// /img/watermelon, a fruit drawing such as /img/fruit/mango.svg, or nothing); these maps
// turn those into real photographs at render time. Anything the owner uploads wins.

/** Cut-out fruit available for each built-in fruit. */
const CUTS = new Set(['apple', 'cucumber', 'mango', 'orange', 'pineapple', 'watermelon']);

/** Ingredient photograph shown when a drink has no bottle photo yet. */
export const INGREDIENT = {
  'watermelon-juice': 'watermelon', 'pineapple-juice': 'pineapple', 'orange-juice': 'orange', 'mango-juice': 'mango',
  'cucumber-juice': 'cucumber', 'tigernut-drink': 'tigernut', 'zobo-drink': 'zobo',
};

/** The cut-out fruit that sits beside a drink's bottle. */
export const COMPANION = {
  'watermelon-juice': 'watermelon', 'pineapple-juice': 'pineapple-slice', 'orange-juice': 'orange', 'mango-juice': 'mango', 'cucumber-juice': 'cucumber',
};

export const isCutBottle = (image) => /^\/img\/[a-z-]+$/.test(image || '');

export const cutImg = (slug, cls = '', { sizes = '160px', eager = false, attrs = '' } = {}) =>
  `<img class="${cls}" src="/img/cut/${slug}-360.webp" srcset="/img/cut/${slug}-360.webp 360w, /img/cut/${slug}-720.webp 720w" sizes="${sizes}" alt="" width="360" height="360"${eager ? '' : ' loading="lazy"'} decoding="async"${attrs}>`;

export const photoImg = (name, { cls = '', alt = '', sizes = '(min-width:900px) 30vw, 90vw', eager = false, dir = 'photo', w = 480, h = 600 } = {}) =>
  `<img class="${cls}" src="/img/${dir}/${name}-480.webp" srcset="/img/${dir}/${name}-480.webp 480w, /img/${dir}/${name}-900.webp 900w" sizes="${sizes}" alt="${alt}" width="${w}" height="${h}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;

/** Source for a fruit tile: the seeded drawings become photographs, uploads stay as they are. */
export function fruitSrc(fruit) {
  const seeded = /^\/img\/fruit\/([a-z-]+)\.svg$/.exec(fruit.image || '');
  if (seeded && CUTS.has(seeded[1])) return `/img/cut/${seeded[1]}-360.webp`;
  return fruit.image || '/img/fruit/generic.svg';
}
