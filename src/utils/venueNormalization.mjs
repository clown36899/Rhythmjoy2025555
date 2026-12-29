const REGION_SUFFIX_RE = /\s*[()（）]\s*(신촌|합정|선릉|사당|강남|강북|홍대|상수|망원|연남|서교|마포|신림|봉천|건대|성수|이태원|서울|부산|대구|인천|대전|광주|수원|분당|판교)\s*[()（）]\s*$/i;
const PAREN_CONTENT_RE = /\s*[()（）][^()（）]{1,12}[()（）]\s*$/;

const CANONICAL_VENUE_ALIASES = [
  [/^경성홀(?:신촌)?$/i, '경성홀'],
  [/^(?:해피홀|happyhall)(?:신촌)?$/i, '해피홀'],
  [/^(?:소셜클럽|쏘셜클럽|sosyalclub)(?:합정)?$/i, '소셜클럽'],
  [/^스윙타임(?:바|빠)?(?:선릉)?$/i, '스윙타임'],
  [/^인더무드(?:신림)?$/i, '인더무드신림'],
  [/^봉천살롱(?:봉천)?$/i, '봉천살롱'],
  [/^(?:사보이볼룸|사보이홀|사보이|savoyballroom(?:bar)?)(?:사당)?$/i, '사보이볼룸'],
  [/^스윙스캔들$/i, '사보이볼룸'],
];

function compactVenueText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[()（）\-_.,·]/g, '');
}

function stripTrailingQualifier(value) {
  return value
    .trim()
    .replace(REGION_SUFFIX_RE, '')
    .replace(PAREN_CONTENT_RE, '')
    .trim();
}

function canonicalVenueAlias(value) {
  const compact = compactVenueText(value);
  const matched = CANONICAL_VENUE_ALIASES.find(([pattern]) => pattern.test(compact));
  return matched?.[1] || null;
}

export function toMapSafeVenueName(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const stripped = stripTrailingQualifier(raw) || raw;
  return canonicalVenueAlias(stripped) || stripped;
}

// Evidence is a sentence or a poster quote, not a standalone venue name. Reuse
// the same aliases for bounded phrases without maintaining another alias table
// in each ingestion validator. Literal quoted-text grounding is checked there.
export function venueEvidenceIncludes(evidence, venue) {
  const expected = compactVenueText(toMapSafeVenueName(venue));
  if (!expected) return false;
  const raw = String(evidence || '').normalize('NFKC');
  if (compactVenueText(raw).includes(expected)) return true;
  const words = raw.split(/[^\p{L}\p{N}()（）._-]+/u).filter(Boolean);
  for (let start = 0; start < words.length; start += 1) {
    for (let length = 1; length <= 5 && start + length <= words.length; length += 1) {
      const alias = canonicalVenueAlias(words.slice(start, start + length).join(' '));
      if (alias && compactVenueText(alias) === expected) return true;
    }
  }
  return false;
}

// A source or venue label can be prepended to every extracted occurrence.
// Only the original header between this date and its first DJ identifies a
// competing venue. Text after the DJ may be a name, directions or promotion.
export function conflictingDatedSocialVenue(evidence, date, venue) {
  if (!venue || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const [year, month, day] = date.split('-').map(Number);
  const raw = String(evidence || '').normalize('NFKC');
  const dates = [...raw.matchAll(/(?<!\d)(?:(20\d{2})\s*[./년-]\s*)?(0?[1-9]|1[0-2])\s*[./월-]\s*(\d{1,2})(?!\d|\s*주)/g)];
  for (const [i, match] of dates.entries()) {
    if ((match[1] && Number(match[1]) !== year) || Number(match[2]) !== month || Number(match[3]) !== day) continue;
    const section = raw.slice(match.index + match[0].length, dates[i + 1]?.index);
    const dj = section.search(/(?<![A-Za-z0-9가-힣])(?:D\s*J(?![A-Za-z])|디제이)/i);
    if (dj < 1 || dj > 100) continue;
    const heading = section.slice(0, dj);
    if (venueEvidenceIncludes(heading, venue)) continue;
    for (const [, name] of CANONICAL_VENUE_ALIASES) {
      if (venueEvidenceIncludes(heading, name) && !venueEvidenceIncludes(venue, name)) return name;
    }
  }
  return '';
}

export function normalizeVenueName(value) {
  const safe = toMapSafeVenueName(value);
  return compactVenueText(safe)
    .replace(/(?:바|홀)$/i, '');
}

function normalizeVenueAddress(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[()（）\-_.,·]/g, '');
}

function venueNameKeys(value) {
  const raw = String(value || '').trim();
  if (!raw) return [];
  const safe = toMapSafeVenueName(raw);
  const withoutQualifier = stripTrailingQualifier(raw);
  return Array.from(new Set([
    compactVenueText(raw),
    compactVenueText(safe),
    compactVenueText(withoutQualifier),
    normalizeVenueName(raw),
    normalizeVenueName(safe),
  ].filter(Boolean)));
}

export function matchVenueRecord(input, venues, { strict = false } = {}) {
  if (strict) venues = venues.filter((venue) => venue.is_active !== false);
  const venueId = input.venue_id ? String(input.venue_id) : '';
  if (venueId) {
    const byId = venues.find((venue) => venue.id && String(venue.id) === venueId);
    if (byId) return byId;
    if (strict) return null;
  }

  const addressKey = normalizeVenueAddress(input.address);
  if (addressKey.length >= 8) {
    const addressMatches = venues.filter((venue) => {
      const venueAddress = normalizeVenueAddress(venue.address);
      return venueAddress.length >= 8 && (venueAddress === addressKey || (!strict && (venueAddress.includes(addressKey) || addressKey.includes(venueAddress))));
    });
    if (strict && addressMatches.length > 1) return null;
    if (addressMatches.length) return addressMatches[0];
  }

  const candidateKeys = new Set(
    [
      input.location,
      input.venue_name,
      ...(input.candidates || []),
    ].flatMap(venueNameKeys),
  );
  if (candidateKeys.size === 0) return null;

  const nameMatches = venues.filter((venue) => venueNameKeys(venue.name).some((key) => candidateKeys.has(key)));
  if (strict) return nameMatches.length === 1 ? nameMatches[0] : null;
  if (nameMatches.length) return nameMatches[0];

  for (const candidate of candidateKeys) {
    if (candidate.length < 2) continue;
    const fuzzy = venues.find((venue) => {
      const venueKeys = venueNameKeys(venue.name);
      return venueKeys.some((key) => key.length >= 2 && (key.includes(candidate) || candidate.includes(key)));
    });
    if (fuzzy) return fuzzy;
  }

  return null;
}

export function getVenueMapUrl(venue) {
  const raw = String(venue?.map_url || '').trim();
  if (!raw) return '';
  if (!raw.startsWith('{')) return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed.kakao || parsed.naver || parsed.google || '';
  } catch {
    return '';
  }
}

export function normalizeVenueStructuredData(structuredData, venues = [], options = {}) {
  const matchedVenue = matchVenueRecord({
    venue_id: structuredData?.venue_id,
    location: structuredData?.location,
    venue_name: structuredData?.venue_name,
    address: structuredData?.address,
  }, venues, options);
  if (options.strict && !matchedVenue) return structuredData;

  const location = toMapSafeVenueName(matchedVenue?.name || structuredData?.location || structuredData?.venue_name || '');
  const address = matchedVenue?.address || structuredData?.address || '';
  const venueId = matchedVenue?.id || structuredData?.venue_id || null;
  const locationLink = structuredData?.location_link || getVenueMapUrl(matchedVenue);

  return {
    ...structuredData,
    ...(location ? { location, venue_name: location } : {}),
    ...(address ? { address } : {}),
    ...(venueId ? { venue_id: venueId } : {}),
    ...(locationLink ? { location_link: locationLink } : {}),
  };
}
