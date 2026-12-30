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

export default {
  async resolve({ url, kind }) {
    if (kind === "artist") return resolveArtist(url);
    if (kind === "album") return resolveAlbum(url);
    if (kind === "song") return resolveSong(url);
    host.fail("unsupported", kind);
  },
};
