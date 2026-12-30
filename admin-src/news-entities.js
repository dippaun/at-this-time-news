// Decode stored news when Admin reads it and before Admin saves edits.
// The underlying connection remains the browser's direct Supabase connection.
import { decodeNewsRecord } from '../lib/html-entities.mjs';

const NEWS_PATH = /\/(?:rest\/v1\/(?:posts|stories|reels|reel_requests|ig_publish_requests|social_items|local_leads|sources|rpc\/(?:ig_request_publish|admin_save_custom_post|admin_create_custom_post))|functions\/v1\/(?:caption-ai|reel-cover|reel-requests|instagram-publish|social-media-sync))\/?$/;

export function createNewsEntityFetch(fetchFn = (...args) => globalThis.fetch(...args)) {
  return async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, globalThis.location?.href || 'http://localhost');
    if (!NEWS_PATH.test(url.pathname)) return fetchFn(input, init);

    let nextInit = init;
    const method = String(init?.method || (input && typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
    if (['POST', 'PATCH', 'PUT'].includes(method) && typeof init?.body === 'string') {
      try {
        const body = JSON.parse(init.body);
        const decoded = decodeNewsRecord(body);
        if (decoded !== body) nextInit = { ...init, body: JSON.stringify(decoded) };
      } catch { /* leave non-JSON bodies unchanged */ }
    }

    const response = await fetchFn(input, nextInit);
    if (!response.ok || method === 'HEAD' || response.status === 204) return response;
    const type = response.headers.get('content-type') || '';
    if (!type.includes('json')) return response;
    try {
      const body = await response.clone().json();
      const decoded = decodeNewsRecord(body);
      if (decoded === body) return response;
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      headers.delete('content-encoding');
      return new Response(JSON.stringify(decoded), { status: response.status, statusText: response.statusText, headers });
    } catch {
      return response;
    }
  };
}
