const API = "https://musicbrainz.org/ws/2";
const WEB = "https://musicbrainz.org";
const COVERS = "https://coverartarchive.org/release";
const PATH_BY_KIND = { artist: "artist", album: "release", song: "recording", label: "label" };
const RESULTS_BY_KIND = { artist: "artists", album: "releases", song: "recordings", label: "labels" };
const SEARCH_KINDS = Object.keys(PATH_BY_KIND);
const SEARCH_PAGE = 25;
const BROWSE_PAGE = 100;
const RELEASE_TYPES = { Album: "album", Single: "single", EP: "ep" };
const NO_LABEL = "157afde4-4bf5-4039-8ad2-5a15acc85176";
const BARCODE = /^\d{8,14}$/;
const LINK = /^https?:\/\/(?:beta\.)?musicbrainz\.org\/(artist|release|recording|label)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/;

function parseLink(url) {
  const match = LINK.exec(url ?? "");
  return match ? { path: match[1], id: match[2] } : null;
}

function canonical(path, id) {
  return `${WEB}/${path}/${id}`;
}

function credits(artistCredit) {
  return (artistCredit ?? []).map((credit) => ({ name: credit.artist.name, url: canonical("artist", credit.artist.id) }));
}

function releaseDate(value) {
  return /^\d{4}(-\d{2}(-\d{2})?)?$/.test(value ?? "") ? value : null;
}

function releaseType(group) {
  if (!group) return null;
  if ((group["secondary-types"] ?? []).includes("Compilation")) return "compilation";
  return RELEASE_TYPES[group["primary-type"]] ?? null;
}

function seconds(milliseconds) {
  return Number.isInteger(milliseconds) && milliseconds > 0 ? Math.round(milliseconds / 1000) : null;
}

function offsetOf(cursor) {
  const offset = Number(cursor ?? 0);
  return Number.isInteger(offset) && offset >= 0 ? offset : 0;
}

function failOnStatus(status) {
  if (status === 404) host.fail("notFound", "MusicBrainz no lo tiene");
  if (status === 429 || status === 503) host.fail("rateLimited", `MusicBrainz ${status}`);
  if (status >= 500) host.fail("unavailable", `MusicBrainz ${status}`);
  if (status !== 200) host.fail("badResponse", `MusicBrainz ${status}`);
}

function parseBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    host.fail("badResponse", "MusicBrainz no respondió JSON");
  }
}

function throttled(status) {
  return status === 429 || status === 503;
}

async function api(path) {
  const request = { url: `${API}${path}${path.includes("?") ? "&" : "?"}fmt=json` };
  let response = await host.http.fetch(request);
  if (throttled(response.status)) response = await host.http.fetch(request);
  failOnStatus(response.status);
  return parseBody(response.body);
}

function locate(url, kind) {
  const link = parseLink(url);
  if (!link) host.fail("notFound", "No es un enlace de MusicBrainz");
  if (PATH_BY_KIND[kind] !== link.path) host.fail("kindMismatch", `El enlace es de ${link.path}`);
  return link;
}

function frontCover(releaseId, size) {
  return `${COVERS}/${releaseId}/front-${size}`;
}

function coverOf(release) {
  return release["cover-art-archive"]?.front === true ? frontCover(release.id, 500) : null;
}

function labelOf(release) {
  return (release["label-info"] ?? []).find((info) => info.label && info.label.id !== NO_LABEL) ?? null;
}

function labelsOf(release) {
  const labels = new Map();
  for (const info of release["label-info"] ?? []) {
    if (info.label && info.label.id !== NO_LABEL && !labels.has(info.label.id)) {
      labels.set(info.label.id, { name: info.label.name, url: canonical("label", info.label.id) });
    }
  }
  return [...labels.values()];
}

function barcodeOf(value) {
  return BARCODE.test(value ?? "") ? value : null;
}

function significant(barcode) {
  return (barcode ?? "").replace(/^0+/, "");
}

function barcodeForms(digits) {
  return [digits, `0${digits}`, `00${digits}`].filter((form) => form.length >= 8 && form.length <= 14);
}

async function resolveNamed(kind, id) {
  const entity = await api(`/${PATH_BY_KIND[kind]}/${id}`);
  return { kind, url: canonical(PATH_BY_KIND[kind], entity.id), name: entity.name, imageUrl: null };
}

function albumTracks(media) {
  const tracks = [];
  for (const medium of media ?? []) {
    for (const track of medium.tracks ?? []) {
      tracks.push({
        url: canonical("recording", track.recording.id),
        title: track.title,
        artists: credits(track["artist-credit"] ?? track.recording["artist-credit"]),
        position: tracks.length + 1,
        disc: medium.position ?? 1,
        durationSec: seconds(track.length ?? track.recording.length),
      });
    }
  }
  return tracks;
}

async function resolveAlbum(id) {
  const release = await api(`/release/${id}?inc=artist-credits+labels+recordings+release-groups`);
  const label = labelOf(release);
  return {
    kind: "album",
    url: canonical("release", release.id),
    title: release.title,
    artists: credits(release["artist-credit"]),
    date: releaseDate(release.date),
    label: label ? { name: label.label.name, url: canonical("label", label.label.id) } : null,
    releaseType: releaseType(release["release-group"]),
    catalogNumber: label?.["catalog-number"] ?? null,
    barcode: barcodeOf(release.barcode),
    imageUrl: coverOf(release),
    tracks: albumTracks(release.media),
  };
}

function rank(release) {
  const type = releaseType(release["release-group"]);
  if (type === "album") return 0;
  if (type === "single" || type === "ep") return 1;
  if (type === "compilation") return 3;
  return 2;
}

function byRankThenDate(a, b) {
  const order = rank(a) - rank(b);
  if (order !== 0) return order;
  const first = releaseDate(a.date) ?? "9999";
  const second = releaseDate(b.date) ?? "9999";
  return first < second ? -1 : first > second ? 1 : 0;
}

function earliestRelease(releases) {
  return [...(releases ?? [])].sort(byRankThenDate)[0] ?? null;
}

function albumOf(release) {
  return release ? { url: canonical("release", release.id), title: release.title } : null;
}

async function resolveSong(id) {
  const recording = await api(`/recording/${id}?inc=artist-credits+releases+release-groups&status=official`);
  return {
    kind: "song",
    url: canonical("recording", recording.id),
    title: recording.title,
    artists: credits(recording["artist-credit"]),
    date: releaseDate(recording["first-release-date"]),
    durationSec: seconds(recording.length),
    album: albumOf(earliestRelease(recording.releases)),
  };
}

function searchItem(kind, item) {
  if (kind === "artist" || kind === "label") {
    return { kind, url: canonical(PATH_BY_KIND[kind], item.id), name: item.name, imageUrl: null };
  }
  if (kind === "album") {
    return {
      kind,
      url: canonical("release", item.id),
      title: item.title,
      artists: credits(item["artist-credit"]),
      date: releaseDate(item.date),
      releaseType: releaseType(item["release-group"]),
      trackCount: item["track-count"] ?? null,
      imageUrl: frontCover(item.id, 250),
    };
  }
  const first = earliestRelease(item.releases);
  return {
    kind,
    url: canonical("recording", item.id),
    title: item.title,
    artists: credits(item["artist-credit"]),
    date: releaseDate(item["first-release-date"]),
    ...(first ? { album: albumOf(first) } : {}),
    imageUrl: first ? frontCover(first.id, 250) : null,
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

async function searchKind(query, kind, offset) {
  const page = await api(`/${PATH_BY_KIND[kind]}?query=${encodeURIComponent(query)}&limit=${SEARCH_PAGE}&offset=${offset}`);
  const items = page[RESULTS_BY_KIND[kind]] ?? [];
  return {
    items: items.map((item) => searchItem(kind, item)),
    next: offset + items.length < (page.count ?? 0) ? offset + SEARCH_PAGE : null,
  };
}

async function searchAll(query, cursor) {
  const pending = allCursor(cursor);
  const lists = [];
  const next = {};
  let failure = null;
  let answered = 0;
  for (const kind of SEARCH_KINDS) {
    if (!(kind in pending)) continue;
    try {
      const page = await searchKind(query, kind, pending[kind]);
      answered += 1;
      lists.push(page.items);
      if (page.next !== null) next[kind] = page.next;
    } catch (error) {
      failure = error;
      next[kind] = pending[kind];
    }
  }
  if (answered === 0 && failure) throw failure;
  return { items: interleave(lists), next: Object.keys(next).length ? JSON.stringify(next) : null };
}

function release(item, role) {
  const label = labelOf(item);
  return {
    url: canonical("release", item.id),
    title: item.title,
    artists: credits(item["artist-credit"]),
    date: releaseDate(item.date),
    releaseType: releaseType(item["release-group"]),
    catalogNumber: label?.["catalog-number"] ?? null,
    role,
    imageUrl: coverOf(item),
  };
}

export default {
  async resolve({ url, kind }) {
    if (!PATH_BY_KIND[kind]) host.fail("unsupported", kind);
    const link = locate(url, kind);
    if (kind === "album") return resolveAlbum(link.id);
    if (kind === "song") return resolveSong(link.id);
    return resolveNamed(kind, link.id);
  },

  async search({ query, kind, cursor }) {
    if (!kind) return searchAll(query, cursor);
    if (!PATH_BY_KIND[kind]) host.fail("unsupported", kind);
    const offset = offsetOf(cursor);
    const page = await searchKind(query, kind, offset);
    return { items: page.items, next: page.next === null ? null : String(page.next) };
  },

  async lookup({ kind, barcode }) {
    if (kind !== "album") host.fail("unsupported", kind);
    const digits = significant(barcodeOf(barcode));
    if (!digits) return { items: [] };
    const query = barcodeForms(digits).map((form) => `barcode:${form}`).join(" OR ");
    const page = await api(`/release?query=${encodeURIComponent(query)}&limit=${SEARCH_PAGE}`);
    const releases = (page.releases ?? []).filter((release) => significant(release.barcode) === digits);
    return {
      items: releases.map((release) => ({
        kind: "album",
        url: canonical("release", release.id),
        title: release.title,
        labels: labelsOf(release),
      })),
    };
  },

  async releases({ url, kind, cursor }) {
    if (kind !== "artist" && kind !== "label") host.fail("unsupported", kind);
    const link = locate(url, kind);
    const offset = offsetOf(cursor);
    const page = await api(
      `/release?${kind}=${link.id}&inc=artist-credits+labels+release-groups&status=official&limit=${BROWSE_PAGE}&offset=${offset}`,
    );
    const items = page.releases ?? [];
    return {
      items: items.map((item) => release(item, kind === "artist" ? "author" : null)),
      next: offset + items.length < (page["release-count"] ?? 0) ? String(offset + BROWSE_PAGE) : null,
    };
  },
};
