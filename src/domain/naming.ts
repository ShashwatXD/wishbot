const MAX_SLUG_CHARS = 40;
const FALLBACK_SLUG = 'app';

export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_CHARS)
    .replace(/-+$/, '');
  return slug || FALLBACK_SLUG;
}

export function numbered(slug: string, n: number): string {
  return n === 1 ? slug : `${slug}-${n}`;
}
