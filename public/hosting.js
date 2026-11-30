// The public build reads its examples from static files. The local app uses its Node routes.
import { parseDraft } from './core/draft.js';
export const staticSite = globalThis.document?.querySelector('meta[name="living-paper-host"]')?.content === 'static';

export function machineURL(id) {
  const name = id ? encodeURIComponent(id) : '';
  if (staticSite) return './site-data/machines/' + (name || 'index') + '.json';
  return '/api/machines' + (name ? '/' + name : '');
}

export async function findPublishedDraft(digest) {
  const index = await fetch('./site-data/living/index.json');
  if (!index.ok) throw new Error('The published paper catalog could not be loaded.');
  const entry = (await index.json()).find(item => item.sha256 === digest);
  if (!entry) return { status: 'none' };
  const res = await fetch('./site-data/living/' + encodeURIComponent(entry.draft));
  if (!res.ok) throw new Error('The published draft could not be loaded.');
  return { status: 'ready', source: 'library', title: entry.title, draft: parseDraft(await res.json()) };
}
