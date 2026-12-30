// Generic stock or symbolic images are not the article's real news photo.
const STOCK_URL_RE = /(?:crime[-_ ]?scene|barrier[-_ ]?tape|police[-_ ]?tape|do[-_ ]?not[-_ ]?cross|stock[-_ ]?(?:photo|image)|representative[-_ ]?(?:photo|image)|symbolic[-_ ]?(?:photo|image)|file[-_ ]?photo|freepik|pexels|pixabay|unsplash|depositphotos|vecteezy|canva\.com|adobestock|stock\.adobe)/i;

export function isGenericStockUrl(url = '', alt = '') {
  let s = String(url || '') + ' ' + String(alt || '');
  try { s = decodeURIComponent(s); } catch {}
  return STOCK_URL_RE.test(s);
}
