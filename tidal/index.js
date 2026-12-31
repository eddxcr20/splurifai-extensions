const API = "https://openapi.tidal.com/v2";
const WEB = "https://tidal.com";
const PATH_BY_KIND = { artist: "artist", album: "album", song: "track" };
const RELATION_BY_KIND = { artist: "artists", album: "albums", song: "tracks" };
const SEARCH_KINDS = ["artist", "album", "song"];
const INCLUDE_BY_KIND = {
  artist: "artists,artists.profileArt",
  album: "albums,albums.artists,albums.coverArt",
  song: "tracks,tracks.artists,tracks.albums,tracks.albums.coverArt",
};
const ALBUM_INCLUDE = "artists,coverArt,items,items.artists";
const ITEMS_INCLUDE = "items,items.artists";
const RELEASES_INCLUDE = "albums,albums.coverArt";
const RELEASE_TYPES = { ALBUM: "album", EP: "ep", SINGLE: "single" };
const ISRC_PATTERN = /^[A-Z0-9]{12}$/;
const DURATION_PATTERN = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/;
const SEARCH_PATH = /^\/searchResults\/[^?]+\/relationships\/(artists|albums|tracks)\?/;

function parseLink(url) {
  const match = /^https?:\/\/(?:www\.|listen\.)?tidal\.com\/(?:browse\/)?(artist|album|track)\/(?:[^/?#]+\/)?(\d+)(?:[/?#]|$)/.exec(
    url ?? "",
  );
  return match ? { path: match[1], id: match[2] } : null;
}

function canonical(path, id) {
  return `${WEB}/${path}/${id}`;
}

function params(entries) {
  return Object.entries(entries)
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join("&");
}

function escaped(path) {
  return path.replace(/\[/g, "%5B").replace(/\]/g, "%5D");
}

function withInclude(path, include) {
  if (/[?&]include=/.test(path)) return escaped(path);
  return escaped(`${path}${path.includes("?") ? "&" : "?"}${params({ include })}`);
}

function failOnStatus(status) {
  if (status === 401) host.fail("accountRequired", "Tidal rechazó la sesión");
  if (status === 404) host.fail("notFound", "Tidal no lo tiene");
  if (status === 429) host.fail("rateLimited", "Tidal pidió esperar");
  if (status >= 500) host.fail("unavailable", `Tidal ${status}`);
  if (status !== 200) host.fail("badResponse", `Tidal ${status}`);
}

function parseBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    host.fail("badResponse", "Tidal no respondió JSON");
  }
}

async function api(path) {
  const response = await host.http.fetch({ url: API + path });
  failOnStatus(response.status);
  return parseBody(response.body);
}

function indexOf(document) {
  return new Map((document.included ?? []).map((resource) => [`${resource.type}:${resource.id}`, resource]));
}

function resourcesOf(resources, identifiers) {
  return identifiers.map((identifier) => resources.get(`${identifier.type}:${identifier.id}`)).filter(Boolean);
}

function related(resources, resource, relation) {
  return resourcesOf(resources, resource.relationships?.[relation]?.data ?? []);
}

function imageOf(resources, resource, relation) {
  const files = related(resources, resource, relation).flatMap((artwork) => artwork.attributes?.files ?? []);
  const largest = files.reduce((best, file) => ((file.meta?.width ?? 0) > (best?.meta?.width ?? -1) ? file : best), null);
  return largest?.href ?? null;
}

function credits(resources, resource) {
  return related(resources, resource, "artists").map((artist) => ({
    name: artist.attributes.name,
    url: canonical("artist", artist.id),
  }));
}

function titleOf(attributes) {
  const version = attributes.version?.trim();
  if (!version || attributes.title.toLowerCase().includes(version.toLowerCase())) return attributes.title;
  return `${attributes.title} (${version})`;
}

function secondsOf(duration) {
  const match = DURATION_PATTERN.exec(duration ?? "");
  if (!match || duration === "PT") return null;
  const [, hours, minutes, seconds] = match;
  return Math.round(Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0));
}

function releaseType(attributes) {
  return RELEASE_TYPES[attributes.albumType ?? attributes.type] ?? null;
}

function releaseDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") ? value : null;
}

function barcodeOf(value) {
  return /^\d{8,14}$/.test(value ?? "") ? value : null;
}

function isrcOf(value) {
  const isrc = typeof value === "string" ? value.trim().toUpperCase() : "";
  return ISRC_PATTERN.test(isrc) ? isrc : null;
}

function albumRef(album) {
  return album ? { url: canonical("album", album.id), title: titleOf(album.attributes) } : null;
}

function firstAlbum(resources, track) {
  return related(resources, track, "albums")[0] ?? null;
}

async function resolveArtist(id) {
  const document = await api(`/artists/${id}?${params({ include: "profileArt" })}`);
  const artist = document.data;
  return {
    kind: "artist",
    url: canonical("artist", artist.id),
    name: artist.attributes.name,
    imageUrl: imageOf(indexOf(document), artist, "profileArt"),
  };
}

function pageTracks(resources, identifiers) {
  return identifiers
    .filter((identifier) => identifier.type === "tracks" && resources.has(`tracks:${identifier.id}`))
    .map((identifier) => {
      const track = resources.get(`tracks:${identifier.id}`);
      return {
        url: canonical("track", track.id),
        title: titleOf(track.attributes),
        isrc: isrcOf(track.attributes.isrc),
        artists: credits(resources, track),
        disc: identifier.meta?.volumeNumber ?? null,
        durationSec: secondsOf(track.attributes.duration),
      };
    });
}

async function albumTracks(document) {
  const items = document.data.relationships.items;
  const tracks = pageTracks(indexOf(document), items.data ?? []);
  let next = items.links?.next ?? null;
  while (next) {
    const page = await api(withInclude(next, ITEMS_INCLUDE));
    tracks.push(...pageTracks(indexOf(page), page.data ?? []));
    next = page.links?.next ?? null;
  }
  return tracks.map((track, index) => ({ ...track, position: index + 1 }));
}

async function resolveAlbum(id) {
  const document = await api(`/albums/${id}?${params({ include: ALBUM_INCLUDE })}`);
  const resources = indexOf(document);
  const album = document.data;
  return {
    kind: "album",
    url: canonical("album", album.id),
    title: titleOf(album.attributes),
    artists: credits(resources, album),
    date: releaseDate(album.attributes.releaseDate),
    label: null,
    releaseType: releaseType(album.attributes),
    catalogNumber: null,
    barcode: barcodeOf(album.attributes.barcodeId),
    imageUrl: imageOf(resources, album, "coverArt"),
    tracks: await albumTracks(document),
  };
}

async function resolveSong(id) {
  const document = await api(`/tracks/${id}?${params({ include: "artists,albums" })}`);
  const resources = indexOf(document);
  const track = document.data;
  const album = firstAlbum(resources, track);
  return {
    kind: "song",
    url: canonical("track", track.id),
    title: titleOf(track.attributes),
    artists: credits(resources, track),
    date: releaseDate(album?.attributes.releaseDate),
    durationSec: secondsOf(track.attributes.duration),
    album: albumRef(album),
  };
}

const RESOLVERS = { artist: resolveArtist, album: resolveAlbum, song: resolveSong };

function searchItem(kind, resources, resource) {
  if (kind === "artist") {
    return {
      kind,
      url: canonical("artist", resource.id),
      name: resource.attributes.name,
      imageUrl: imageOf(resources, resource, "profileArt"),
    };
  }
  if (kind === "album") {
    return {
      kind,
      url: canonical("album", resource.id),
      title: titleOf(resource.attributes),
      artists: credits(resources, resource),
      releaseType: releaseType(resource.attributes),
      trackCount: resource.attributes.numberOfTrackItems ?? resource.attributes.numberOfItems ?? null,
      imageUrl: imageOf(resources, resource, "coverArt"),
    };
  }
  const album = firstAlbum(resources, resource);
  return {
    kind,
    url: canonical("track", resource.id),
    title: titleOf(resource.attributes),
    artists: credits(resources, resource),
    album: albumRef(album),
    imageUrl: album ? imageOf(resources, album, "coverArt") : null,
  };
}

function searchPage(kind, resources, identifiers, next) {
  return {
    kind,
    items: resourcesOf(resources, identifiers).map((resource) => searchItem(kind, resources, resource)),
    next: next ?? null,
  };
}

async function firstSearch(text, kinds) {
  const include = kinds.map((kind) => INCLUDE_BY_KIND[kind]).join(",");
  const document = await api(`/searchResults?${params({ "filter[query]": text, include })}`);
  const result = Array.isArray(document.data) ? document.data[0] : document.data;
  const resources = indexOf(document);
  return kinds.map((kind) => {
    const relation = result?.relationships?.[RELATION_BY_KIND[kind]];
    return searchPage(kind, resources, relation?.data ?? [], relation?.links?.next);
  });
}

async function nextSearch(kind, path) {
  const page = await api(withInclude(path, INCLUDE_BY_KIND[kind]));
  return searchPage(kind, indexOf(page), page.data ?? [], page.links?.next);
}

function searchPathOf(kind, path) {
  const match = SEARCH_PATH.exec(path ?? "");
  return match && match[1] === RELATION_BY_KIND[kind] ? path : null;
}

function interleave(lists) {
  const items = [];
  for (let index = 0; lists.some((list) => index < list.length); index += 1) {
    for (const list of lists) if (index < list.length) items.push(list[index]);
  }
  return items;
}

function pendingOf(cursor) {
  try {
    const parsed = JSON.parse(cursor ?? "null") ?? {};
    return SEARCH_KINDS.filter((kind) => searchPathOf(kind, parsed[kind]));
  } catch {
    return [];
  }
}

async function searchAll(text, cursor) {
  const pending = pendingOf(cursor);
  const parsed = pending.length ? JSON.parse(cursor) : {};
  const pages = pending.length
    ? await Promise.all(pending.map((kind) => nextSearch(kind, parsed[kind])))
    : await firstSearch(text, SEARCH_KINDS);
  const next = Object.fromEntries(pages.filter((page) => page.next).map((page) => [page.kind, page.next]));
  return {
    items: interleave(pages.map((page) => page.items)),
    next: Object.keys(next).length ? JSON.stringify(next) : null,
  };
}

async function searchKind(text, kind, cursor) {
  const path = searchPathOf(kind, cursor);
  const [page] = path ? [await nextSearch(kind, path)] : await firstSearch(text, [kind]);
  return { items: page.items, next: page.next };
}

function release(resources, album) {
  return {
    url: canonical("album", album.id),
    title: titleOf(album.attributes),
    date: releaseDate(album.attributes.releaseDate),
    releaseType: releaseType(album.attributes),
    catalogNumber: null,
    role: null,
    imageUrl: imageOf(resources, album, "coverArt"),
  };
}

async function releasesOf(id) {
  const releases = [];
  let path = `/artists/${id}/relationships/albums`;
  while (path) {
    const page = await api(withInclude(path, RELEASES_INCLUDE));
    const resources = indexOf(page);
    releases.push(...resourcesOf(resources, page.data ?? []).map((album) => release(resources, album)));
    path = page.links?.next ?? null;
  }
  return releases;
}

async function lookupSong(value) {
  const isrc = isrcOf(value);
  if (!isrc) return { items: [] };
  const document = await api(`/tracks?${params({ "filter[isrc]": isrc, include: "albums" })}`);
  const resources = indexOf(document);
  return {
    items: (document.data ?? []).map((track) => ({
      kind: "song",
      url: canonical("track", track.id),
      title: titleOf(track.attributes),
      isrc: isrcOf(track.attributes.isrc),
      album: albumRef(firstAlbum(resources, track)),
    })),
  };
}

function locate(url, kind) {
  const link = parseLink(url);
  if (!link) host.fail("notFound", "No es un enlace de Tidal");
  if (PATH_BY_KIND[kind] !== link.path) host.fail("kindMismatch", `El enlace es de ${link.path}`);
  return link;
}

export default {
  async resolve({ url, kind }) {
    if (!RESOLVERS[kind]) host.fail("unsupported", kind);
    const link = locate(url, kind);
    return RESOLVERS[kind](link.id);
  },

  async search({ query, kind, cursor }) {
    if (!kind) return searchAll(query, cursor);
    if (!RELATION_BY_KIND[kind]) host.fail("unsupported", kind);
    return searchKind(query, kind, cursor);
  },

  async releases({ url, kind }) {
    if (kind !== "artist") host.fail("unsupported", kind);
    const link = locate(url, "artist");
    return { items: await releasesOf(link.id), next: null };
  },

  async lookup({ kind, isrc }) {
    if (kind !== "song") host.fail("unsupported", kind);
    return lookupSong(isrc);
  },
};
