const API = "https://api.deezer.com";
const WEB = "https://www.deezer.com";
const PATH_BY_KIND = { artist: "artist", album: "album", song: "track" };
const SEARCH_KINDS = ["artist", "album", "song"];
const SEARCH_PAGE = 25;
const LIST_PAGE = 100;
const IMPORT_PAGE = 5000;
const SAVED_BY_KIND = { artist: "artists", album: "albums", song: "tracks" };
const RELEASE_TYPES = { album: "album", single: "single", ep: "ep", compile: "compilation" };
const ISRC_PATTERN = /^[A-Z0-9]{12}$/;
const NOT_FOUND = 800;

function parseLink(url) {
  const match = /^https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(artist|album|track)\/(\d+)/.exec(url ?? "");
  return match ? { path: match[1], id: match[2] } : null;
}

function canonical(path, id) {
  return `${WEB}/${path}/${id}`;
}

function credit(artist) {
  return { name: artist.name, url: canonical("artist", artist.id) };
}

function releaseType(recordType) {
  return RELEASE_TYPES[recordType] ?? null;
}

function releaseDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") && !value.startsWith("0000") ? value : null;
}

function barcodeOf(value) {
  return /^\d{8,14}$/.test(value ?? "") ? value : null;
}

function isrcOf(value) {
  const isrc = typeof value === "string" ? value.trim().toUpperCase() : "";
  return ISRC_PATTERN.test(isrc) ? isrc : null;
}

function likedAtOf(seconds) {
  const date = new Date(typeof seconds === "number" ? seconds * 1000 : Number.NaN);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function withPage(path, index, limit) {
  return `${path}${path.includes("?") ? "&" : "?"}index=${index}&limit=${limit}`;
}

function failOnStatus(status) {
  if (status === 429 || status >= 500) host.fail("unavailable", `Deezer ${status}`);
  if (status !== 200) host.fail("badResponse", `Deezer ${status}`);
}

function failOnError(error) {
  if (error.code === 4) host.fail("rateLimited", error.message);
  if (error.code === NOT_FOUND) host.fail("notFound", error.message);
  host.fail("badResponse", error.message);
}

function parseBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    host.fail("badResponse", "Deezer no respondió JSON");
  }
}

async function fetchBody(path) {
  const response = await host.http.fetch({ url: API + path });
  failOnStatus(response.status);
  return parseBody(response.body);
}

async function api(path) {
  const body = await fetchBody(path);
  if (body.error) failOnError(body.error);
  return body;
}

async function pagesFrom(path, start, size = LIST_PAGE) {
  const items = [];
  let index = start;
  while (true) {
    const page = await api(withPage(path, index, size));
    items.push(...page.data);
    if (!page.next) return items;
    index += size;
  }
}

function parseProfile(url) {
  const match = /^https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?profile\/(\d+)/.exec(url ?? "");
  return match ? match[1] : null;
}

async function locateProfile(url) {
  const direct = parseProfile(url);
  if (direct) return direct;
  const followed = await host.http.fetch({ url, method: "HEAD" });
  return parseProfile(followed.url);
}

async function locate(url) {
  const direct = parseLink(url);
  if (direct) return direct;
  const followed = await host.http.fetch({ url, method: "HEAD" });
  return parseLink(followed.url);
}

function cursorIndex(cursor) {
  const index = Number(cursor ?? 0);
  return Number.isInteger(index) && index >= 0 ? index : 0;
}

async function resolveArtist(id) {
  const artist = await api(`/artist/${id}`);
  return { kind: "artist", url: canonical("artist", artist.id), name: artist.name, imageUrl: artist.picture_xl ?? null };
}

function albumTrack(track, index) {
  return {
    url: canonical("track", track.id),
    title: track.title,
    isrc: isrcOf(track.isrc),
    artists: [credit(track.artist)],
    position: index + 1,
    disc: track.disk_number ?? null,
    durationSec: track.duration ?? null,
  };
}

async function resolveAlbum(id) {
  const album = await api(`/album/${id}`);
  const tracks = await pagesFrom(`/album/${album.id}/tracks`, 0);
  const credits = album.contributors?.length ? album.contributors : [album.artist];
  return {
    kind: "album",
    url: canonical("album", album.id),
    title: album.title,
    artists: credits.map(credit),
    date: releaseDate(album.release_date),
    label: album.label ? { name: album.label, url: null } : null,
    releaseType: releaseType(album.record_type),
    catalogNumber: null,
    barcode: barcodeOf(album.upc),
    imageUrl: album.cover_xl ?? null,
    tracks: tracks.map(albumTrack),
  };
}

async function resolveSong(id) {
  const track = await api(`/track/${id}`);
  const credits = track.contributors?.length ? track.contributors : [track.artist];
  return {
    kind: "song",
    url: canonical("track", track.id),
    title: track.title,
    artists: credits.map(credit),
    date: releaseDate(track.release_date),
    durationSec: track.duration ?? null,
    album: track.album ? { url: canonical("album", track.album.id), title: track.album.title } : null,
  };
}

const RESOLVERS = { artist: resolveArtist, album: resolveAlbum, song: resolveSong };

function searchItem(kind, item) {
  if (kind === "artist") return { kind, url: canonical("artist", item.id), name: item.name, imageUrl: item.picture_xl ?? null };
  if (kind === "album") {
    return {
      kind,
      url: canonical("album", item.id),
      title: item.title,
      artists: [credit(item.artist)],
      releaseType: releaseType(item.record_type),
      trackCount: item.nb_tracks ?? null,
      imageUrl: item.cover_xl ?? null,
    };
  }
  return {
    kind,
    url: canonical("track", item.id),
    title: item.title,
    artists: [credit(item.artist)],
    album: { url: canonical("album", item.album.id), title: item.album.title },
    imageUrl: item.album.cover_xl ?? null,
  };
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
  if (!cursor) return fresh;
  try {
    const parsed = JSON.parse(cursor);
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
    const index = pending[kind];
    const page = await api(`/search/${PATH_BY_KIND[kind]}?q=${encodeURIComponent(query)}&index=${index}&limit=${SEARCH_PAGE}`);
    lists.push(page.data.map((item) => searchItem(kind, item)));
    if (page.next) next[kind] = index + SEARCH_PAGE;
  }
  return { items: interleave(lists), next: Object.keys(next).length ? JSON.stringify(next) : null };
}

function importItem(kind, item) {
  const liked = { ...searchItem(kind, item), likedAt: likedAtOf(item.time_add) };
  if (kind === "album") return { ...liked, tracks: null };
  if (kind !== "song") return liked;
  return {
    ...liked,
    isrc: null,
    position: null,
    disc: null,
    album: {
      url: canonical("album", item.album.id),
      title: item.album.title,
      trackCount: null,
      date: null,
      artists: [credit(item.artist)],
    },
  };
}

async function lookupSong(value) {
  const isrc = isrcOf(value);
  if (!isrc) return { items: [] };
  const track = await fetchBody(`/track/isrc:${isrc}`);
  if (track.error?.code === NOT_FOUND) return { items: [] };
  if (track.error) failOnError(track.error);
  return {
    items: [
      {
        kind: "song",
        url: canonical("track", track.id),
        title: track.title,
        isrc: isrcOf(track.isrc),
        album: track.album ? { url: canonical("album", track.album.id), title: track.album.title } : null,
      },
    ],
  };
}

function release(album) {
  return {
    url: canonical("album", album.id),
    title: album.title,
    date: releaseDate(album.release_date),
    releaseType: releaseType(album.record_type),
    catalogNumber: null,
    role: null,
    imageUrl: album.cover_xl ?? null,
  };
}

export default {
  async resolve({ url, kind }) {
    if (!RESOLVERS[kind]) host.fail("unsupported", kind);
    const link = await locate(url);
    if (!link) host.fail("notFound", "No es un enlace de Deezer");
    if (PATH_BY_KIND[kind] !== link.path) host.fail("kindMismatch", `El enlace es de ${link.path}`);
    return RESOLVERS[kind](link.id);
  },

  async search({ query, kind, cursor }) {
    if (!kind) return searchAll(query, cursor);
    if (!PATH_BY_KIND[kind]) host.fail("unsupported", kind);
    const index = cursorIndex(cursor);
    const page = await api(`/search/${PATH_BY_KIND[kind]}?q=${encodeURIComponent(query)}&index=${index}&limit=${SEARCH_PAGE}`);
    return {
      items: page.data.map((item) => searchItem(kind, item)),
      next: page.next ? String(index + SEARCH_PAGE) : null,
    };
  },

  async import({ profile, kind }) {
    if (!SAVED_BY_KIND[kind]) host.fail("unsupported", kind);
    const id = await locateProfile(profile);
    if (!id) host.fail("notFound", "No es un perfil de Deezer");
    const saved = await pagesFrom(`/user/${id}/${SAVED_BY_KIND[kind]}`, 0, IMPORT_PAGE);
    return { items: saved.map((item) => importItem(kind, item)), next: null };
  },

  async lookup({ kind, isrc }) {
    if (kind !== "song") host.fail("unsupported", kind);
    return lookupSong(isrc);
  },

  async releases({ url, kind, cursor }) {
    if (kind !== "artist") host.fail("unsupported", kind);
    const link = await locate(url);
    if (!link) host.fail("notFound", "No es un enlace de Deezer");
    if (link.path !== "artist") host.fail("kindMismatch", `El enlace es de ${link.path}`);
    const albums = await pagesFrom(`/artist/${link.id}/albums`, cursorIndex(cursor));
    return { items: albums.map(release), next: null };
  },
};
