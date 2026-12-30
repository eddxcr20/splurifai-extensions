const SITE = "https://soundcloud.com";
const LINK = /^https?:\/\/(?:www\.|m\.)?soundcloud\.com((?:\/[A-Za-z0-9_-]+)+)\/?(?:[?#].*)?$/i;
const SHORT = /^https?:\/\/on\.soundcloud\.com\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/i;
const TABS = new Set(["albums", "comments", "followers", "following", "likes", "popular-tracks", "reposts", "sets", "spotlight", "tracks"]);
const PATHS = { artist: ["artist"], album: ["album", "song"], song: ["song"] };
const RELEASE_TYPES = new Set(["album", "ep", "single", "compilation"]);
const IMAGE = /^https:\/\/i1\.sndcdn\.com\/((?:artworks|avatars)-[A-Za-z0-9_-]+)-large\.(jpg|png)$/;
const HYDRATION = /<script>window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/;
const DAY = /^(\d{4}-\d{2}-\d{2})/;
const NO_DATA = "SoundCloud no dio los datos de la página";
const DOWNLOADS = "https://api-v2.soundcloud.com/tracks";
const MEDIA = /^https:\/\/cf-media\.sndcdn\.com\//;
const TRACK = /^\d+$/;
const RANGE = /^bytes (\d+)-\d+\/(\d+)$/;
const HEAD_BYTES = 65536;
const LINK_KEY = "download:";
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const FORMATS = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "audio/mpeg": "mp3",
  "audio/aiff": "aiff",
  "audio/x-aiff": "aiff",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/ogg": "ogg",
};
const CODECS = { mp3: "mp3", m4a: "aac" };

function text(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function linkOf(url) {
  const match = LINK.exec(url ?? "");
  if (!match) return null;
  const parts = match[1].split("/").filter(Boolean);
  if (parts.length === 1 || (parts.length === 2 && TABS.has(parts[1].toLowerCase()))) {
    return { path: "artist", url: `${SITE}/${parts[0]}` };
  }
  if (parts.length === 2) return { path: "song", url: `${SITE}/${parts.join("/")}` };
  if (parts.length === 3 && parts[1].toLowerCase() === "sets") return { path: "album", url: `${SITE}/${parts.join("/")}` };
  return null;
}

function expected(link, kind) {
  if (!link) host.fail("notFound", "No es un enlace de SoundCloud");
  if (!PATHS[kind].includes(link.path)) host.fail("kindMismatch", `El enlace es de ${link.path}`);
  return link;
}

function failOnStatus(status) {
  if (status === 404 || status === 410) host.fail("notFound", `SoundCloud ${status}`);
  if (status === 429) host.fail("rateLimited", "SoundCloud pidió esperar");
  if (status >= 500) host.fail("unavailable", `SoundCloud ${status}`);
  if (status !== 200) host.fail("badResponse", `SoundCloud ${status}`);
}

async function fetchPage(url) {
  const response = await host.http.fetch({ url });
  failOnStatus(response.status);
  return response;
}

async function pageOf(url, kind) {
  const short = SHORT.exec(url ?? "");
  if (short) {
    const response = await fetchPage(`https://on.soundcloud.com/${short[1]}`);
    return { link: expected(linkOf(response.url), kind), body: response.body };
  }
  const link = expected(linkOf(url), kind);
  const response = await fetchPage(link.url);
  return { link, body: response.body };
}

function dataOf(body, name) {
  const json = HYDRATION.exec(body ?? "")?.[1];
  if (json === undefined) host.fail("badResponse", NO_DATA);
  let items = null;
  try {
    items = JSON.parse(json);
  } catch {
    host.fail("badResponse", NO_DATA);
  }
  const data = Array.isArray(items) ? items.find((item) => item?.hydratable === name)?.data : null;
  if (!data || typeof data !== "object") host.fail("badResponse", NO_DATA);
  return data;
}

function canonical(permalink, fallback) {
  return linkOf(permalink)?.url ?? fallback;
}

function titleOf(item) {
  const title = text(item?.title);
  if (title === null) host.fail("badResponse", NO_DATA);
  return title;
}

function credit(user) {
  const name = text(user?.username) ?? text(user?.permalink);
  if (name === null) host.fail("badResponse", NO_DATA);
  return { name, url: canonical(user.permalink_url, null) };
}

function imageOf(url) {
  const match = IMAGE.exec(url ?? "");
  return match ? `https://i1.sndcdn.com/${match[1]}-t500x500.${match[2]}` : null;
}

function dayOf(value) {
  return DAY.exec(text(value) ?? "")?.[1] ?? null;
}

function releaseDate(item) {
  return dayOf(item.release_date) ?? dayOf(item.display_date);
}

function seconds(sound) {
  const milliseconds = sound.full_duration ?? sound.duration;
  return Number.isFinite(milliseconds) && milliseconds > 0 ? Math.round(milliseconds / 1000) : null;
}

function labelOf(item) {
  const name = text(item.label_name);
  return name === null ? null : { name, url: null };
}

function trackOf(sound, position, fallback) {
  return {
    url: canonical(sound.permalink_url, fallback),
    title: titleOf(sound),
    isrc: text(sound.publisher_metadata?.isrc),
    artists: [credit(sound.user)],
    position,
    disc: 1,
    durationSec: seconds(sound),
  };
}

function singleOf(link, sound) {
  const track = trackOf(sound, 1, link.url);
  return {
    kind: "album",
    url: track.url,
    title: track.title,
    artists: track.artists,
    date: releaseDate(sound),
    label: labelOf(sound),
    releaseType: "single",
    catalogNumber: null,
    barcode: null,
    imageUrl: imageOf(sound.artwork_url),
    tracks: [track],
  };
}

function isComplete(playlist) {
  const tracks = Array.isArray(playlist.tracks) ? playlist.tracks : [];
  return (
    tracks.length > 0 &&
    tracks.length === playlist.track_count &&
    tracks.every((track) => text(track?.title) !== null && track.user && text(track.permalink_url) !== null)
  );
}

function albumOf(link, playlist) {
  if (playlist.is_album !== true) host.fail("unsupportedRelease", "Es una lista de reproducción, no un lanzamiento");
  if (!isComplete(playlist)) host.fail("unsupportedRelease", "SoundCloud no da todas las canciones de este álbum");
  return {
    kind: "album",
    url: canonical(playlist.permalink_url, link.url),
    title: titleOf(playlist),
    artists: [credit(playlist.user)],
    date: releaseDate(playlist),
    label: labelOf(playlist),
    releaseType: RELEASE_TYPES.has(playlist.set_type) ? playlist.set_type : null,
    catalogNumber: null,
    barcode: null,
    imageUrl: imageOf(playlist.artwork_url),
    tracks: playlist.tracks.map((sound, index) => trackOf(sound, index + 1, null)),
  };
}

async function resolveArtist(url) {
  const { link, body } = await pageOf(url, "artist");
  const user = dataOf(body, "user");
  const artist = credit(user);
  return { kind: "artist", url: artist.url ?? link.url, name: artist.name, imageUrl: imageOf(user.avatar_url) };
}

async function resolveAlbum(url) {
  const { link, body } = await pageOf(url, "album");
  if (link.path === "song") return singleOf(link, dataOf(body, "sound"));
  return albumOf(link, dataOf(body, "playlist"));
}

async function resolveSong(url) {
  const { link, body } = await pageOf(url, "song");
  const sound = dataOf(body, "sound");
  const track = trackOf(sound, 1, link.url);
  return {
    kind: "song",
    url: track.url,
    title: track.title,
    artists: track.artists,
    date: releaseDate(sound),
    durationSec: track.durationSec,
    album: { url: track.url, title: track.title },
  };
}

function parsedJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function songLinkOf(links) {
  for (const link of Array.isArray(links) ? links : []) {
    const parsed = linkOf(link);
    if (parsed?.path === "song") return parsed;
  }
  return null;
}

async function downloadLink(track) {
  const response = await host.http.fetch({ url: `${DOWNLOADS}/${track}/download` });
  if (response.status === 401 || response.status === 403) host.fail("accountRequired", "SoundCloud rechazó la llave o la sesión");
  failOnStatus(response.status);
  const link = parsedJson(response.body)?.redirectUri;
  if (typeof link !== "string" || !MEDIA.test(link)) host.fail("badResponse", "SoundCloud no dio el enlace del archivo");
  await host.storage.set({ key: `${LINK_KEY}${track}`, value: link });
  return link;
}

async function fileRange(url, start, end) {
  const response = await host.http.fetch({ url, binary: true, headers: { range: `bytes=${start}-${end - 1}` } });
  if (response.status === 403 || response.status === 410) return null;
  failOnStatus(response.status === 206 ? 200 : response.status);
  const range = RANGE.exec(response.headers?.["content-range"] ?? "");
  if (response.status !== 206 || !range || Number(range[1]) !== start) host.fail("badResponse", "SoundCloud no dio el archivo por partes");
  return { total: Number(range[2]), headers: response.headers, body: response.body };
}

function bytesOf(text) {
  const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
  let value = 0;
  let bits = 0;
  let at = 0;
  for (const char of text) {
    const digit = BASE64.indexOf(char);
    if (digit < 0) continue;
    value = ((value << 6) | digit) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[at] = (value >> bits) & 0xff;
      at += 1;
    }
  }
  return bytes.subarray(0, at);
}

function ascii(bytes, at, length) {
  return String.fromCharCode(...bytes.subarray(at, at + length));
}

function little(bytes, at, length) {
  let value = 0;
  for (let index = length - 1; index >= 0; index -= 1) value = value * 256 + bytes[at + index];
  return value;
}

function wavOf(bytes) {
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WAVE") return {};
  for (let at = 12; at + 24 <= bytes.length; at += 8 + little(bytes, at + 4, 4) + (little(bytes, at + 4, 4) % 2)) {
    if (ascii(bytes, at, 4) === "fmt ") {
      return { channels: little(bytes, at + 10, 2), sampleRate: little(bytes, at + 12, 4), bitDepth: little(bytes, at + 22, 2) };
    }
  }
  return {};
}

function flacOf(bytes) {
  if (ascii(bytes, 0, 4) !== "fLaC" || (bytes[4] & 0x7f) !== 0 || bytes.length < 22) return {};
  return {
    sampleRate: (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4),
    channels: ((bytes[20] >> 1) & 7) + 1,
    bitDepth: (((bytes[20] & 1) << 4) | (bytes[21] >> 4)) + 1,
  };
}

const AUDIO = { wav: wavOf, flac: flacOf };

function fileNameOf(disposition) {
  const encoded = /filename\*=utf-8''([^;]+)/i.exec(disposition ?? "")?.[1];
  if (encoded === undefined) return null;
  try {
    return text(decodeURIComponent(encoded));
  } catch {
    return null;
  }
}

function offerOf(track, sound, head) {
  const format = FORMATS[(head.headers?.["content-type"] ?? "").split(";")[0].trim().toLowerCase()] ?? null;
  const audio = AUDIO[format]?.(bytesOf(head.body ?? "")) ?? {};
  const duration = sound.full_duration ?? sound.duration;
  return {
    id: track,
    size: head.total,
    container: format,
    codec: CODECS[format] ?? null,
    bitrate: null,
    variableBitrate: null,
    sampleRate: audio.sampleRate ?? null,
    bitDepth: audio.bitDepth ?? null,
    channels: audio.channels ?? null,
    durationMs: Number.isFinite(duration) && duration > 0 ? duration : null,
    release: null,
    fileName: fileNameOf(head.headers?.["content-disposition"]),
  };
}

async function downloadableSound(links) {
  const link = songLinkOf(links);
  if (!link) return null;
  const sound = dataOf((await fetchPage(link.url)).body, "sound");
  return sound.downloadable === true && sound.has_downloads_left === true ? sound : null;
}

async function downloadable(args) {
  return { downloadable: (await downloadableSound(args?.links)) !== null };
}

async function offers(args) {
  const sound = await downloadableSound(args?.links);
  if (sound === null) return { offers: [] };
  const track = String(sound.id);
  if (!TRACK.test(track)) host.fail("badResponse", NO_DATA);
  const head = await fileRange(await downloadLink(track), 0, HEAD_BYTES);
  if (head === null) host.fail("unavailable", "SoundCloud rechazó el enlace del archivo");
  return { offers: [offerOf(track, sound, head)] };
}

async function open(args) {
  const track = typeof args?.offerId === "string" && TRACK.test(args.offerId) ? args.offerId : null;
  if (track === null) host.fail("notFound", "Falta la oferta");
  const { start, end } = args;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start) host.fail("unsupported", "Rango no válido");
  const kept = await host.storage.get({ key: `${LINK_KEY}${track}` });
  if (kept === null) host.fail("notFound", "SoundCloud no dio esta descarga");
  const range = (await fileRange(kept, start, end)) ?? (await fileRange(await downloadLink(track), start, end));
  if (range === null) host.fail("unavailable", "SoundCloud rechazó el enlace del archivo");
  return { start, totalSize: range.total, data: range.body };
}

async function status(args) {
  if (typeof args?.offerId !== "string" || args.offerId === "") host.fail("notFound", "Falta la oferta");
  return { phase: "ready", provider: { name: null }, progress: null, queuePosition: null, waitSeconds: null };
}

export default {
  offers,
  downloadable,
  open,
  status,

  async cancel() {
    return null;
  },

  async resolve({ url, kind }) {
    if (kind === "artist") return resolveArtist(url);
    if (kind === "album") return resolveAlbum(url);
    if (kind === "song") return resolveSong(url);
    host.fail("unsupported", kind);
  },
};
