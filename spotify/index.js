const API = "https://api.spotify.com/v1";
const WEB = "https://open.spotify.com";
const PATH_BY_KIND = { artist: "artist", album: "album", song: "track" };
const RESULTS_BY_KIND = { artist: "artists", album: "albums", song: "tracks" };
const RELEASE_TYPES = { album: "album", single: "single", compilation: "compilation" };
const AUTHOR_GROUPS = "album,single,compilation";
const GUEST_GROUPS = `${AUTHOR_GROUPS},appears_on`;
const SEARCH_KINDS = Object.keys(PATH_BY_KIND);
const SEARCH_PAGE = 10;
const SEARCH_END = 1000;
const LIST_PAGE = 50;
const RELEASES_PAGE = 10;
const IMPORT_PAGES = 10;
const PAID_ACCOUNT = /premium/i;

function parseLink(url) {
  const match = /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z0-9-]+\/)?(?:embed\/)?(artist|album|track)\/([A-Za-z0-9]{22})(?:[/?#]|$)/.exec(
    url ?? "",
  );
  return match ? { path: match[1], id: match[2] } : null;
}

function canonical(path, id) {
  return `${WEB}/${path}/${id}`;
}

function credit(artist) {
  return { name: artist.name, url: artist.id ? canonical("artist", artist.id) : null };
}

function releaseType(albumType) {
  return RELEASE_TYPES[albumType] ?? null;
}

function releaseDate(value) {
  return /^\d{4}(-\d{2}(-\d{2})?)?$/.test(value ?? "") && !value.startsWith("0000") ? value : null;
}

function barcodeOf(value) {
  return /^\d{8,14}$/.test(value ?? "") ? value : null;
}

function imageOf(images) {
  const largest = [...(images ?? [])].sort((first, second) => (second.width ?? 0) - (first.width ?? 0))[0];
  return largest?.url ?? null;
}

function seconds(milliseconds) {
  return Number.isInteger(milliseconds) && milliseconds > 0 ? Math.round(milliseconds / 1000) : null;
}

function withPage(path, offset, limit) {
  return `${path}${path.includes("?") ? "&" : "?"}limit=${limit}&offset=${offset}`;
}

function cursorIndex(cursor) {
  const index = Number(cursor ?? 0);
  return Number.isInteger(index) && index >= 0 ? index : 0;
}

function parseBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    host.fail("badResponse", "Spotify no respondió JSON");
  }
}

function messageOf(text) {
  try {
    return JSON.parse(text)?.error?.message ?? "";
  } catch {
    return "";
  }
}

function failOnStatus(response) {
  const { status } = response;
  if (status === 200) return;
  const message = `Spotify ${status} ${messageOf(response.body)}`.trim();
  if (status === 401) host.fail("accountRequired", message);
  if (status === 403 && PAID_ACCOUNT.test(message)) host.fail("paidAccountRequired", message);
  if (status === 404) host.fail("notFound", message);
  if (status === 429) host.fail("rateLimited", message);
  if (status >= 500) host.fail("unavailable", message);
  host.fail("badResponse", message);
}

async function api(path) {
  const response = await host.http.fetch({ url: API + path });
  failOnStatus(response);
  return parseBody(response.body);
}

async function locate(url, kind) {
  const link = parseLink(url);
  if (!link) host.fail("notFound", "No es un enlace de Spotify");
  if (PATH_BY_KIND[kind] !== link.path) host.fail("kindMismatch", `El enlace es de ${link.path}`);
  return link.id;
}

async function resolveArtist(id) {
  const artist = await api(`/artists/${id}`);
  return { kind: "artist", url: canonical("artist", artist.id), name: artist.name, imageUrl: imageOf(artist.images) };
}

async function albumTracks(album) {
  const tracks = [...album.tracks.items];
  let next = album.tracks.next;
  while (next) {
    const page = await api(withPage(`/albums/${album.id}/tracks`, tracks.length, LIST_PAGE));
    tracks.push(...page.items);
    next = page.items.length ? page.next : null;
  }
  return tracks;
}

function albumTrack(track, index) {
  return {
    url: canonical("track", track.id),
    title: track.name,
    artists: track.artists.map(credit),
    position: index + 1,
    disc: track.disc_number ?? null,
    durationSec: seconds(track.duration_ms),
  };
}

async function resolveAlbum(id) {
  const album = await api(`/albums/${id}`);
  const tracks = await albumTracks(album);
  return {
    kind: "album",
    url: canonical("album", album.id),
    title: album.name,
    artists: album.artists.map(credit),
    date: releaseDate(album.release_date),
    label: null,
    releaseType: releaseType(album.album_type),
    catalogNumber: null,
    barcode: barcodeOf(album.external_ids?.upc),
    imageUrl: imageOf(album.images),
    tracks: tracks.map(albumTrack),
  };
}

async function resolveSong(id) {
  const track = await api(`/tracks/${id}`);
  return {
    kind: "song",
    url: canonical("track", track.id),
    title: track.name,
    artists: track.artists.map(credit),
    date: releaseDate(track.album?.release_date),
    durationSec: seconds(track.duration_ms),
    album: track.album ? { url: canonical("album", track.album.id), title: track.album.name } : null,
  };
}

const RESOLVERS = { artist: resolveArtist, album: resolveAlbum, song: resolveSong };

function listedItem(kind, item) {
  if (kind === "artist") return { kind, url: canonical("artist", item.id), name: item.name, imageUrl: imageOf(item.images) };
  if (kind === "album") {
    return {
      kind,
      url: canonical("album", item.id),
      title: item.name,
      artists: item.artists.map(credit),
      releaseType: releaseType(item.album_type),
      trackCount: item.total_tracks ?? null,
      imageUrl: imageOf(item.images),
    };
  }
  return {
    kind,
    url: canonical("track", item.id),
    title: item.name,
    artists: item.artists.map(credit),
    album: { url: canonical("album", item.album.id), title: item.album.name },
    imageUrl: imageOf(item.album.images),
  };
}

function listed(kind, items) {
  return items.filter((item) => item?.id && !item.is_local).map((item) => listedItem(kind, item));
}

function interleave(lists) {
  const items = [];
  for (let index = 0; lists.some((list) => index < list.length); index += 1) {
    for (const list of lists) if (index < list.length) items.push(list[index]);
  }
  return items;
}

async function searchAll(query, cursor) {
  const offset = cursorIndex(cursor);
  const types = SEARCH_KINDS.map((kind) => PATH_BY_KIND[kind]).join(",");
  const body = await api(`/search?q=${encodeURIComponent(query)}&type=${types}&limit=${SEARCH_PAGE}&offset=${offset}`);
  const pages = SEARCH_KINDS.map((kind) => body[RESULTS_BY_KIND[kind]] ?? { items: [], next: null });
  const following = offset + SEARCH_PAGE;
  return {
    items: interleave(pages.map((page, index) => listed(SEARCH_KINDS[index], page.items))),
    next: pages.some((page) => page.next) && following < SEARCH_END ? String(following) : null,
  };
}

function isrcOf(value) {
  const isrc = String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z0-9]{12}$/.test(isrc) ? isrc : null;
}

function likedAt(entry) {
  const time = Date.parse(entry?.added_at ?? "");
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function savedTracks(album) {
  const tracks = album.tracks?.items ?? [];
  const whole = !album.tracks?.next && tracks.length > 0 && tracks.length >= (album.total_tracks ?? 0);
  return whole ? tracks.filter((track) => track?.id).map(albumTrack) : null;
}

function importedItem(kind, entry) {
  if (kind === "artist") return { ...listedItem(kind, entry), likedAt: null };
  if (kind === "album") {
    const album = entry.album;
    return {
      ...listedItem(kind, album),
      date: releaseDate(album.release_date),
      barcode: barcodeOf(album.external_ids?.upc),
      likedAt: likedAt(entry),
      tracks: savedTracks(album),
    };
  }
  const track = entry.track;
  return {
    ...listedItem(kind, track),
    durationSec: seconds(track.duration_ms),
    likedAt: likedAt(entry),
    isrc: isrcOf(track.external_ids?.isrc),
    position: track.track_number ?? null,
    disc: track.disc_number ?? null,
    album: {
      url: canonical("album", track.album.id),
      title: track.album.name,
      trackCount: track.album.total_tracks ?? null,
      date: releaseDate(track.album.release_date),
      artists: (track.album.artists ?? []).map(credit),
    },
  };
}

function imported(kind, entries) {
  const item = kind === "artist" ? (entry) => entry : (entry) => entry?.[SAVED_FIELD[kind]];
  return entries
    .filter((entry) => item(entry)?.id && !item(entry).is_local)
    .map((entry) => importedItem(kind, entry));
}

async function followedArtists(cursor) {
  const items = [];
  let after = cursor ?? null;
  for (let pages = 0; pages < IMPORT_PAGES; pages += 1) {
    const query = after ? `&after=${encodeURIComponent(after)}` : "";
    const page = (await api(`/me/following?type=artist&limit=${LIST_PAGE}${query}`)).artists;
    items.push(...page.items);
    after = page.next && page.items.length ? page.cursors?.after ?? null : null;
    if (!after) return { items, next: null };
  }
  return { items, next: after };
}

async function savedItems(path, cursor) {
  const items = [];
  let offset = cursorIndex(cursor);
  for (let pages = 0; pages < IMPORT_PAGES; pages += 1) {
    const page = await api(withPage(path, offset, LIST_PAGE));
    items.push(...page.items);
    offset += page.items.length;
    if (!page.next || !page.items.length) return { items, next: null };
  }
  return { items, next: String(offset) };
}

const SAVED_FIELD = { album: "album", song: "track" };

const FILE_LISTS = { artist: "artists", album: "albums", song: "tracks" };
const FILE_PAGE = 10000;
const URI_PATHS = { artist: "artist", album: "album", song: "track" };

function uriId(uri, kind) {
  const match = /^spotify:(artist|album|track):([A-Za-z0-9]{22})$/.exec(uri ?? "");
  return match && match[1] === URI_PATHS[kind] ? match[2] : null;
}

function fileLibrary(text) {
  let library = null;
  try {
    library = JSON.parse(text);
  } catch {
    host.fail("invalidFile", "El archivo no es JSON");
  }
  const lists = Object.values(FILE_LISTS);
  if (!library || lists.some((list) => !Array.isArray(library[list]))) {
    host.fail("invalidFile", "El archivo no es YourLibrary.json de Spotify");
  }
  return library;
}

function fileCredits(name) {
  return typeof name === "string" && name.trim() ? [{ name, url: null }] : [];
}

function fileItem(kind, entry) {
  const id = uriId(entry?.uri, kind);
  if (kind === "artist") {
    return id && entry.name ? { kind, url: canonical("artist", id), name: entry.name, likedAt: null } : null;
  }
  if (kind === "album") {
    return id && entry.album
      ? { kind, url: canonical("album", id), title: entry.album, artists: fileCredits(entry.artist), likedAt: null }
      : null;
  }
  return id && entry.track
    ? {
        kind,
        url: canonical("track", id),
        title: entry.track,
        artists: fileCredits(entry.artist),
        likedAt: null,
        album: entry.album ? { title: entry.album, artists: fileCredits(entry.artist) } : null,
      }
    : null;
}

function fromFile(kind, text, cursor) {
  const entries = fileLibrary(text)[FILE_LISTS[kind]];
  const start = cursorIndex(cursor);
  const end = start + FILE_PAGE;
  return {
    items: entries.slice(start, end).map((entry) => fileItem(kind, entry)).filter((item) => item),
    next: end < entries.length ? String(end) : null,
  };
}

const SAVED = {
  artist: followedArtists,
  album: (cursor) => savedItems("/me/albums", cursor),
  song: (cursor) => savedItems("/me/tracks", cursor),
};

function release(album, artistId) {
  const authored = !artistId || (album.artists ?? []).some((artist) => artist.id === artistId);
  return {
    url: canonical("album", album.id),
    title: album.name,
    date: releaseDate(album.release_date),
    releaseType: releaseType(album.album_type),
    catalogNumber: null,
    role: authored ? "author" : "guest",
    imageUrl: imageOf(album.images),
  };
}

async function artistAlbums(id, guests) {
  const albums = new Map();
  let offset = 0;
  while (true) {
    const page = await api(withPage(`/artists/${id}/albums?include_groups=${guests ? GUEST_GROUPS : AUTHOR_GROUPS}`, offset, RELEASES_PAGE));
    for (const album of page.items.filter((item) => item?.id)) albums.set(album.id, album);
    offset += page.items.length;
    if (!page.items.length || offset >= (page.total ?? 0)) return [...albums.values()];
  }
}

export default {
  async checkAccount() {
    await api("/me");
    return {};
  },

  async resolve({ url, kind }) {
    if (!RESOLVERS[kind]) host.fail("unsupported", kind);
    return RESOLVERS[kind](await locate(url, kind));
  },

  async search({ query, kind, cursor }) {
    if (!kind) return searchAll(query, cursor);
    if (!PATH_BY_KIND[kind]) host.fail("unsupported", kind);
    const offset = cursorIndex(cursor);
    const body = await api(
      `/search?q=${encodeURIComponent(query)}&type=${PATH_BY_KIND[kind]}&limit=${SEARCH_PAGE}&offset=${offset}`,
    );
    const page = body[RESULTS_BY_KIND[kind]];
    const following = offset + SEARCH_PAGE;
    return {
      items: listed(kind, page.items),
      next: page.next && following < SEARCH_END ? String(following) : null,
    };
  },

  async import({ account, file, kind, cursor }) {
    if (!SAVED[kind]) host.fail("unsupported", kind);
    if (typeof file === "string") return fromFile(kind, file, cursor);
    if (account !== true) host.fail("unsupported", "Spotify importa desde tu cuenta o desde YourLibrary.json");
    const page = await SAVED[kind](cursor);
    return { items: imported(kind, page.items), next: page.next };
  },

  async releases({ url, kind, guests }) {
    if (kind !== "artist") host.fail("unsupported", kind);
    const id = await locate(url, "artist");
    const albums = await artistAlbums(id, guests === true);
    return { items: albums.map((album) => release(album, id)), next: null };
  },
};
