import { readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const OUTPUT = new URL('../data/offers.json', import.meta.url);
const TEMP_OUTPUT = new URL(`../data/offers.json.${process.pid}.tmp`, import.meta.url);
const DAY = 24 * 60 * 60 * 1000;
const OSLO_HOUR = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Oslo',
});

function httpsUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? value.trim() : null;
  } catch {
    return null;
  }
}

function dateMs(value, endOfDay = false) {
  if (typeof value !== 'string' || !value.trim()) return NaN;
  const input = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const midnightUtc = Date.parse(input + 'T00:00:00Z');
    if (!Number.isFinite(midnightUtc) || new Date(midnightUtc).toISOString().slice(0, 10) !== input) return NaN;
    const day = midnightUtc + (endOfDay ? DAY : 0);
    return day - Number(OSLO_HOUR.format(day)) * 60 * 60 * 1000 - (endOfDay ? 1 : 0);
  }
  return Date.parse(input.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
}

function validateFeed(payload, now) {
  const revision = dateMs(payload?.updatedAt);
  if (!Number.isFinite(revision) || revision > now + 5 * 60 * 1000 || !Array.isArray(payload.offers)) {
    throw new Error('Kilden må levere et gyldig updatedAt og en offers-liste.');
  }
  const seen = new Set();
  const offers = [];
  for (const [index, offer] of payload.offers.entries()) {
    const id = typeof offer?.id === 'string' || typeof offer?.id === 'number' ? String(offer.id).trim() : '';
    const chain = typeof offer?.chain === 'string' ? offer.chain.trim() : '';
    const pages = Array.isArray(offer?.pages) ? offer.pages.map(httpsUrl) : [];
    const end = dateMs(offer?.validTo, true);
    const start = offer?.validFrom == null || offer.validFrom === '' ? -Infinity : dateMs(offer.validFrom);
    const publish = offer?.publish == null || offer.publish === '' ? -Infinity : dateMs(offer.publish);
    if (!id || !chain || seen.has(id) || !pages.length || pages.some(page => !page) ||
        !Number.isFinite(end) || Number.isNaN(start) || Number.isNaN(publish) || Math.max(start, publish) > end) {
      throw new Error(`Ugyldig eller ufullstendig avis på rad ${index + 1} i kilden.`);
    }
    seen.add(id);
    if (end >= now) {
      offers.push({ ...offer, id, chain, pages, imageUrl: httpsUrl(offer.imageUrl) || pages[0] });
    }
  }
  if (!offers.length) throw new Error('Kilden inneholder ingen gyldige eller kommende tilbudsaviser.');
  offers.sort((a, b) => a.chain.localeCompare(b.chain, 'nb') || a.id.localeCompare(b.id));
  return { updatedAt: new Date(revision).toISOString(), offers };
}

async function fetchFeed(url, token) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  for (let attempt = 1; attempt <= 3; attempt++) {
    let response;
    try {
      response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
    } catch {
      if (attempt === 3) throw new Error('Katalogkilden svarte ikke. Kontroller tilkobling og kildeadresse.');
      await wait(attempt * 1000);
      continue;
    }
    if (response.ok) return response.json();
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Katalogkilden avviste tilgangen (HTTP ${response.status}). Kontroller leverandørens tilgang og OFFERS_FEED_TOKEN.`);
    }
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt === 3) throw new Error(`Katalogkilden svarte HTTP ${response.status}.`);
    const retryAfter = Number(response.headers.get('Retry-After')) * 1000;
    await wait(Math.min(10000, Math.max(attempt * 1000, retryAfter || 0)));
  }
}

async function run() {
  const url = httpsUrl(process.env.OFFERS_FEED_URL);
  if (!url) throw new Error('Sett OFFERS_FEED_URL til den endelige HTTPS-adressen til en godkjent JSON-kilde.');
  const now = Date.now();
  const payload = await fetchFeed(url, process.env.OFFERS_FEED_TOKEN);
  const feed = validateFeed(payload, now);
  let previous = null;
  try {
    previous = JSON.parse(await readFile(OUTPUT, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  const previousRevision = dateMs(previous?.updatedAt);
  const revision = dateMs(feed.updatedAt);
  if (revision < previousRevision) throw new Error('Kilden er eldre enn katalogen som er publisert.');
  if (revision === previousRevision && Array.isArray(previous.offers)) {
    const previousCurrent = previous.offers.filter(offer => dateMs(offer.validTo, true) >= now);
    if (JSON.stringify(feed.offers) !== JSON.stringify(previousCurrent)) {
      throw new Error('Kilden har endrede aviser med uendret updatedAt.');
    }
    console.log(`Ingen endringer i ${feed.offers.length} aviser.`);
    return;
  }
  await writeFile(TEMP_OUTPUT, JSON.stringify(feed, null, 2) + '\n');
  await rename(TEMP_OUTPUT, OUTPUT);
  console.log(`Klargjorde ${feed.offers.length} gyldige eller kommende aviser.`);
}

try {
  await run();
} catch (error) {
  // Feil skal være synlig i Actions, og publisert JSON beholdes til neste gyldige oppdatering.
  console.error(error instanceof SyntaxError ? 'Katalogkilden leverte ugyldig JSON.' : error.message);
  process.exitCode = 1;
}
