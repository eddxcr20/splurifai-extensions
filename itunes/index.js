const API = "https://itunes.apple.com";
const WEB = "https://music.apple.com";
const DEFAULT_COUNTRY = "us";
const SEARCH_PAGE = 25;
const SEARCH_LIMIT = 200;
const RELEASES_LIMIT = 200;
const SEARCH_KINDS = ["artist", "album", "song"];
const ENTITY_BY_KIND = { artist: "musicArtist", album: "album", song: "song" };
const RESOLVERS = { artist: resolveArtist, album: resolveAlbum, song: resolveSong };
const LINK =
  /^https?:\/\/(?:geo\.)?(?:music|itunes)\.apple\.com\/(?:([a-z]{2})\/)?(artist|album|song)\/(?:[^/?#]+\/)?(?:id)?(\d+)\/?(?:[?#]|$)/i;
const SONG_IN_ALBUM = /[?&]i=(\d+)(?:[&#]|$)/;
const TYPE_SUFFIX = / - (Single|EP)$/;
const RELEASE_TYPES = { Single: "single", EP: "ep" };
const SEPARATORS = /\s*,\s*(?:&\s+)?|\s+&\s+|\s+x\s+/;
const GUEST_SEPARATORS = /\s*,\s*(?:(?:&|and)\s+)?|\s+&\s+|\s+x\s+|\s+and\s+(?!the\s)/;
const LIST_BEFORE = /(?:^|,\s*|\s&\s*|\sx\s*)$/;
const LIST_AFTER = /^(?:$|\s*,|\s+&\s|\s+x\s)/;
const FEATURED = /[([]\s*feat\.\s+([^()[\]]+)[)\]]/gi;
const ARTWORK_SIZE = /\/\d+x\d+bb\.(\w+)$/;
const NO_NAMES = new Map();

function parseLink(url) {
  const match = LINK.exec(url ?? "");
  if (!match) return null;
  const country = (match[1] ?? DEFAULT_COUNTRY).toLowerCase();
  const song = match[2].toLowerCase() === "album" ? SONG_IN_ALBUM.exec(url) : null;
  if (song) return { kind: "song", id: song[1], country };
  return { kind: match[2].toLowerCase(), id: match[3], country };
}

function canonical(kind, id) {
  return `${WEB}/${kind}/${id}`;
}

function params(entries) {
  return Object.entries(entries)
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join("&");
}

function failOnStatus(status) {
  if (status === 403 || status === 429) host.fail("rateLimited", "Apple pidió esperar");
  if (status >= 500) host.fail("unavailable", `Apple ${status}`);
  if (status !== 200) host.fail("badResponse", `Apple ${status}`);
}

function parseBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    host.fail("badResponse", "Apple no respondió JSON");
  }
}

async function api(path, query) {
  const response = await host.http.fetch({ url: `${API}/${path}?${params(query)}` });
  failOnStatus(response.status);
  return parseBody(response.body).results ?? [];
}

function namesOf(results) {
  return new Map(results.filter((result) => result.wrapperType === "artist").map((result) => [result.artistId, result.artistName]));
}

function namesIn(text, separators) {
  return text
    .split(separators)
    .map((name) => name.trim())
    .filter((name) => name !== "");
}

function placeOf(text, name) {
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    if (LIST_BEFORE.test(text.slice(0, at)) && LIST_AFTER.test(text.slice(at + name.length))) return at;
  }
  return -1;
}

function unlinked(text) {
  return namesIn(text, SEPARATORS).map((name) => ({ name }));
}

function creditsOf(text, artistId, names) {
  const name = names.get(artistId);
  const at = name ? placeOf(text, name) : -1;
  if (at < 0) return unlinked(text);
  return [
    ...unlinked(text.slice(0, at)),
    { name, url: canonical("artist", artistId) },
    ...unlinked(text.slice(at + name.length)),
  ];
}

function songCreditsOf(track, names) {
  const credits = creditsOf(track.artistName, track.artistId, names);
  const known = new Set(credits.map((credit) => credit.name.toLowerCase()));
  for (const [, guests] of track.trackName.matchAll(FEATURED)) {
    for (const name of namesIn(guests, GUEST_SEPARATORS)) {
      if (known.has(name.toLowerCase())) continue;
      known.add(name.toLowerCase());
      credits.push({ name });
    }
  }
  return credits;
}

function titled(collectionName) {
  const match = TYPE_SUFFIX.exec(collectionName);
  if (!match) return { title: collectionName, releaseType: "album" };
  return { title: collectionName.slice(0, match.index), releaseType: RELEASE_TYPES[match[1]] };
}

function dateOf(value) {
  return /^\d{4}-\d{2}-\d{2}/.test(value ?? "") ? value.slice(0, 10) : null;
}

function secondsOf(milliseconds) {
  return Number.isFinite(milliseconds) ? Math.round(milliseconds / 1000) : null;
}

function imageOf(result) {
  return result.artworkUrl100 ? result.artworkUrl100.replace(ARTWORK_SIZE, "/1200x1200bb.$1") : null;
}

function isSong(result) {
  return result.wrapperType === "track" && result.kind === "song";
}

function albumRef(track) {
  return { url: canonical("album", track.collectionId), title: titled(track.collectionName).title };
}

function found(result) {
  if (!result) host.fail("notFound", "Apple no lo tiene");
  return result;
}

async function resolveArtist(link) {
  const results = await api("lookup", { id: link.id, country: link.country });
  const artist = found(results.find((result) => result.wrapperType === "artist"));
  return { kind: "artist", url: canonical("artist", artist.artistId), name: artist.artistName, imageUrl: null };
}

function albumTracks(results, names) {
  return results
    .filter(isSong)
    .sort((first, second) => first.discNumber - second.discNumber || first.trackNumber - second.trackNumber)
    .map((track, index) => ({
      url: canonical("song", track.trackId),
      title: track.trackName,
      artists: songCreditsOf(track, names),
      disc: track.discNumber,
      durationSec: secondsOf(track.trackTimeMillis),
      position: index + 1,
    }));
}

async function resolveAlbum(link) {
  const results = await api("lookup", {
    id: link.id,
    entity: "song,musicArtist",
    limit: RELEASES_LIMIT,
    country: link.country,
  });
  const album = found(results.find((result) => result.wrapperType === "collection"));
  const names = namesOf(results);
  return {
    kind: "album",
    url: canonical("album", album.collectionId),
    ...titled(album.collectionName),
    artists: creditsOf(album.artistName, album.artistId, names),
    date: dateOf(album.releaseDate),
    label: null,
    catalogNumber: null,
    barcode: null,
    imageUrl: imageOf(album),
    tracks: albumTracks(results, names),
  };
}

async function resolveSong(link) {
  const results = await api("lookup", { id: link.id, entity: "musicArtist", country: link.country });
  const track = found(results.find(isSong));
  return {
    kind: "song",
    url: canonical("song", track.trackId),
    title: track.trackName,
    artists: songCreditsOf(track, namesOf(results)),
    date: dateOf(track.releaseDate),
    durationSec: secondsOf(track.trackTimeMillis),
    album: albumRef(track),
  };
}

function searchItem(kind, result) {
  if (kind === "artist") {
    return { kind, url: canonical("artist", result.artistId), name: result.artistName, imageUrl: null };
  }
  if (kind === "album") {
    return {
      kind,
      url: canonical("album", result.collectionId),
      ...titled(result.collectionName),
      artists: creditsOf(result.artistName, result.artistId, NO_NAMES),
      trackCount: result.trackCount ?? null,
      imageUrl: imageOf(result),
    };
  }
  return {
    kind,
    url: canonical("song", result.trackId),
    title: result.trackName,
    artists: songCreditsOf(result, NO_NAMES),
    album: albumRef(result),
    imageUrl: imageOf(result),
  };
}

async function searchPage(query, kind, offset) {
  const limit = Math.min(offset + SEARCH_PAGE, SEARCH_LIMIT);
  const results = await api("search", {
    term: query,
    media: "music",
    entity: ENTITY_BY_KIND[kind],
    limit,
    country: DEFAULT_COUNTRY,
  });
  return {
    items: results.slice(offset).map((result) => searchItem(kind, result)),
    next: results.length === limit && limit < SEARCH_LIMIT ? limit : null,
  };
}

function cursorIndex(cursor) {
  const index = Number(cursor ?? 0);
  return Number.isInteger(index) && index >= 0 ? index : 0;
}

function interleave(lists) {
  const items = [];
  for (let index = 0; lists.some((list) => index < list.length); index += 1) {
    for (const list of lists) if (index < list.length) items.push(list[index]);
  }
  return items;
}

function allCursor(cursor) {
  const fresh = Object.fromEntries(SEARCH_KINDS.map((kind) => [kind, 0]));
  try {
    const parsed = JSON.parse(cursor ?? "null") ?? {};
    const pending = Object.fromEntries(
      SEARCH_KINDS.filter((kind) => Number.isInteger(parsed[kind]) && parsed[kind] >= 0).map((kind) => [kind, parsed[kind]]),
    );
    return Object.keys(pending).length ? pending : fresh;
  } catch {
    return fresh;
  }
}

async function searchAll(query, cursor) {
  const pending = allCursor(cursor);
  const lists = [];
  const next = {};
  for (const kind of SEARCH_KINDS) {
    if (!(kind in pending)) continue;
    const page = await searchPage(query, kind, pending[kind]);
    lists.push(page.items);
    if (page.next !== null) next[kind] = page.next;
  }
  return { items: interleave(lists), next: Object.keys(next).length ? JSON.stringify(next) : null };
}

async function releasesOf(link, guests) {
  const results = await api("lookup", {
    id: link.id,
    entity: "album",
    limit: RELEASES_LIMIT,
    sort: "recent",
    country: link.country,
  });
  const artist = found(results.find((result) => result.wrapperType === "artist"));
  return results
    .filter((result) => result.wrapperType === "collection")
    .map((album) => ({
      url: canonical("album", album.collectionId),
      ...titled(album.collectionName),
      date: dateOf(album.releaseDate),
      catalogNumber: null,
      role: album.artistId === artist.artistId || placeOf(album.artistName, artist.artistName) >= 0 ? "author" : "guest",
      imageUrl: imageOf(album),
    }))
    .filter((release) => guests || release.role === "author");
}

function locate(url, kind) {
  const link = parseLink(url);
  if (!link) host.fail("notFound", "No es un enlace de Apple Music");
  if (link.kind !== kind) host.fail("kindMismatch", `El enlace es de ${link.kind}`);
  return link;
}

export default {
  async resolve({ url, kind }) {
    if (!RESOLVERS[kind]) host.fail("unsupported", kind);
    return RESOLVERS[kind](locate(url, kind));
  },

  async search({ query, kind, cursor }) {
    if (!kind) return searchAll(query, cursor);
    if (!ENTITY_BY_KIND[kind]) host.fail("unsupported", kind);
    const page = await searchPage(query, kind, cursorIndex(cursor));
    return { items: page.items, next: page.next === null ? null : String(page.next) };
  },

  async releases({ url, kind, guests }) {
    if (kind !== "artist") host.fail("unsupported", kind);
    return { items: await releasesOf(locate(url, "artist"), guests === true), next: null };
  },
};
