// Read-only Instagram media listing for audit. Never publishes, deletes, comments or messages.
const ig = String(process.env.IG_USER_ID || '').trim();
const tok = String(process.env.IG_ACCESS_TOKEN || '').trim();
if (!ig || !tok) { console.log(JSON.stringify({ error: 'missing credentials' })); process.exit(0); }
const out = [];
let url = 'https://graph.facebook.com/v21.0/' + encodeURIComponent(ig) + '/media?fields=id,caption,media_type,media_product_type,permalink,timestamp&limit=50';
for (let i = 0; i < 3 && url; i++) {
  const res = await fetch(url, { headers: { authorization: 'Bearer ' + tok } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) { console.log(JSON.stringify({ error: j.error?.message || ('HTTP ' + res.status), code: j.error?.code })); break; }
  for (const m of j.data || []) out.push({ id: m.id, type: m.media_product_type || m.media_type, permalink: m.permalink, timestamp: m.timestamp, caption: String(m.caption || '').slice(0, 160) });
  url = j.paging?.next || null;
  if (out.length >= 60) break;
}
console.log('IG_AUDIT_BEGIN');
console.log(JSON.stringify(out, null, 1));
console.log('IG_AUDIT_END');
