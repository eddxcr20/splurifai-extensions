const LINK = /^https?:\/\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\.bandcamp\.com(\/[^?#]*)?(?:[?#].*)?$/i;
const ITEM_PATH = /^\/(album|track)\/([^/?#]+)\/?$/;
const BAND_PATHS = ["", "/", "/music", "/music/"];
const IMAGES = "https://f4.bcbits.com/img";
const PHOTO = /^https:\/\/f4\.bcbits\.com\/img\/(\d+)_\d+\.jpg$/;
const MONTHS = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
const ENTITIES = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: "\u00a0" };
const LABEL_NAV = "a";
const RELEASES = ["album", "track"];

function parseLink(url) {
  const match = LINK.exec(url ?? "");
  if (!match) return null;
  const band = `https://${match[1].toLowerCase()}.bandcamp.com`;
  const path = match[2] ?? "";
  if (BAND_PATHS.includes(path)) return { band, path: "band", url: band };
  const item = ITEM_PATH.exec(path);
  return item ? { band, path: item[1], url: `${band}/${item[1]}/${item[2]}` } : null;
}

function bandOf(url) {
  return parseLink(url)?.band ?? null;
}

function within(band, path) {
  return parseLink(path.startsWith("/") ? band + path : path);
}

function unescape(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
    if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? entity;
    const point = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return String.fromCodePoint(point);
  });
}

function textOf(html) {
  return unescape(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

function attribute(body, name) {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(body);
  return match ? parseJson(unescape(match[1])) : null;
}

function linkedData(body) {
  const match = /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/.exec(body);
  return match ? parseJson(match[1]) : null;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    host.fail("badResponse", "Bandcamp no dio sus datos");
  }
}

function isoDate(value) {
  const match = /^(\d{2}) ([A-Z][a-z]{2}) (\d{4})/.exec(value ?? "");
  return match && MONTHS[match[2]] ? `${match[3]}-${MONTHS[match[2]]}-${match[1]}` : null;
}

function cover(artId) {
  return Number.isInteger(artId) && artId > 0 ? `${IMAGES}/a${String(artId).padStart(10, "0")}_10.jpg` : null;
}

function seconds(duration) {
  const rounded = Math.round(duration ?? 0);
  return rounded > 0 ? rounded : null;
}

function barcodeOf(value) {
  return /^\d{8,14}$/.test(value ?? "") ? value : null;
}

function failOnStatus(status) {
  if (status === 404 || status === 410) host.fail("notFound", `Bandcamp ${status}`);
  if (status === 429) host.fail("rateLimited", "Bandcamp pidió esperar");
  if (status >= 500) host.fail("unavailable", `Bandcamp ${status}`);
  if (status !== 200) host.fail("badResponse", `Bandcamp ${status}`);
}

async function page(url) {
  const response = await host.http.fetch({ url });
  failOnStatus(response.status);
  return { link: parseLink(response.url) ?? parseLink(url), body: response.body };
}

function locate(url, ...paths) {
  const link = parseLink(url);
  if (!link) host.fail("notFound", "No es un enlace de Bandcamp");
  if (!paths.includes(link.path)) host.fail("kindMismatch", `El enlace es de ${link.path}`);
  return link;
}

function bandData(body) {
  const band = attribute(body, "data-band");
  if (!band || typeof band.is_label !== "boolean" || typeof band.name !== "string") {
    host.fail("badResponse", "Bandcamp no dio los datos de la página");
  }
  return band;
}

function photoOf(body) {
  const tag = /<img[^>]*class="band-photo"[^>]*>/.exec(body)?.[0] ?? "";
  const source = /\ssrc="([^"]*)"/.exec(tag)?.[1] ?? "";
  const match = PHOTO.exec(source);
  return match ? `${IMAGES}/${match[1]}_10.jpg` : null;
}

async function bandPage(url, kind) {
  const link = locate(url, "band");
  const { body } = await page(`${link.band}/music`);
  const band = bandData(body);
  if (band.is_label !== (kind === "label")) host.fail("kindMismatch", band.is_label ? "Es una disquera" : "Es un artista");
  return { link, band, body };
}

async function resolveBand(url, kind) {
  const { link, band, body } = await bandPage(url, kind);
  return { kind, url: link.band, name: band.name, imageUrl: photoOf(body) };
}

function isLabelPage(publisher) {
  return (publisher?.subjectOf ?? []).some((page) =>
    (page.additionalProperty ?? []).some((property) => property.name === "nav_type" && property.value === LABEL_NAV),
  );
}

function knownCredits(data) {
  const known = new Map();
  const byArtist = bandOf(data.byArtist?.["@id"]);
  if (byArtist) known.set(data.byArtist.name, byArtist);
  const publisher = bandOf(data.publisher?.["@id"]);
  if (publisher && !isLabelPage(data.publisher)) known.set(data.publisher.name, publisher);
  return known;
}

function credit(name, known) {
  return { name, url: known.get(name) ?? null };
}

function labelOf(data) {
  const record = (data.albumRelease ?? []).find((release) => release.recordLabel?.name)?.recordLabel;
  if (record) return { name: record.name, url: bandOf(record["@id"]) };
  if (isLabelPage(data.publisher)) return { name: data.publisher.name, url: bandOf(data.publisher["@id"]) };
  return null;
}

function itemData(body, type) {
  const tralbum = attribute(body, "data-tralbum");
  const data = linkedData(body);
  if (!tralbum || !data || tralbum.item_type !== type || !Array.isArray(tralbum.trackinfo)) {
    host.fail("badResponse", "Bandcamp no dio los datos de la página");
  }
  return { tralbum, data };
}

function withoutArtist(title, artist) {
  return artist && title.startsWith(`${artist} - `) ? title.slice(artist.length + 3) : title;
}

function albumTrack(info, band, recordings, known, artists) {
  const link = within(band, info.title_link);
  const recording = recordings.get(link.url);
  const artist = info.artist ?? recording?.byArtist?.name ?? null;
  return {
    url: link.url,
    title: recording?.name ?? withoutArtist(info.title, info.artist),
    isrc: null,
    artists: artist ? [credit(artist, known)] : artists,
    position: info.track_num,
    disc: 1,
    durationSec: seconds(info.duration),
  };
}

async function resolveAlbum(url) {
  const target = locate(url, "album", "track");
  if (target.path === "track") return resolveSingle(target);
  const { link, body } = await page(target.url);
  const { tralbum, data } = itemData(body, "album");
  const known = knownCredits(data);
  const artists = [credit(data.byArtist?.name ?? tralbum.artist, known)];
  const recordings = new Map(
    (data.track?.itemListElement ?? []).map((element) => [element.item?.["@id"], element.item]),
  );
  return {
    kind: "album",
    url: link.url,
    title: data.name,
    artists,
    date: isoDate(data.datePublished ?? tralbum.album_release_date),
    label: labelOf(data),
    releaseType: null,
    catalogNumber: null,
    barcode: barcodeOf(tralbum.current?.upc),
    imageUrl: cover(tralbum.art_id),
    tracks: tralbum.trackinfo
      .filter((info) => info.title_link && within(link.band, info.title_link)?.path === "track")
      .map((info) => albumTrack(info, link.band, recordings, known, artists)),
  };
}

async function trackOf(target) {
  const { link, body } = await page(target.url);
  const { tralbum, data } = itemData(body, "track");
  const known = knownCredits(data);
  const info = tralbum.trackinfo[0] ?? {};
  const album = tralbum.album_url ? within(link.band, tralbum.album_url) : null;
  return {
    link,
    tralbum,
    data,
    artists: [credit(info.artist ?? data.byArtist?.name ?? tralbum.artist, known)],
    durationSec: seconds(info.duration),
    album: album?.path === "album" ? { url: album.url, title: data.inAlbum?.name ?? null } : null,
  };
}

async function resolveSingle(target) {
  const { link, tralbum, data, artists, durationSec, album } = await trackOf(target);
  if (album) host.fail("kindMismatch", "Es una canción de un álbum");
  return {
    kind: "album",
    url: link.url,
    title: data.name,
    artists,
    date: isoDate(data.datePublished),
    label: labelOf({ albumRelease: data.inAlbum?.albumRelease, publisher: data.publisher }),
    releaseType: "single",
    catalogNumber: null,
    barcode: barcodeOf(tralbum.current?.upc),
    imageUrl: cover(tralbum.art_id),
    tracks: [{ url: link.url, title: data.name, isrc: null, artists, position: 1, disc: 1, durationSec }],
  };
}

async function resolveSong(url) {
  const { link, data, artists, durationSec, album } = await trackOf(locate(url, "track"));
  return {
    kind: "song",
    url: link.url,
    title: data.name,
    artists,
    date: isoDate(data.datePublished),
    durationSec,
    album: album ?? { url: link.url, title: data.name },
  };
}

function gridReleases(body, band) {
  const items = [];
  for (const match of body.matchAll(/<li data-item-id="(?:album|track)-\d+"[\s\S]*?<\/li>/g)) {
    const item = match[0];
    const href = /<a href="([^"]*)"/.exec(item)?.[1];
    const title = /<p class="title">([\s\S]*?)(?:<br>|<\/p>)/.exec(item)?.[1];
    const artist = /<span class="artist-override">([\s\S]*?)<\/span>/.exec(item)?.[1];
    const art = /\/img\/a(\d+)_\d+\.jpg/.exec(item)?.[1];
    if (href && title) {
      items.push({
        link: within(band, unescape(href)),
        title: textOf(title),
        artist: artist ? textOf(artist) : null,
        imageUrl: art ? `${IMAGES}/a${art}_10.jpg` : null,
      });
    }
  }
  return items;
}

function indexReleases(body, band) {
  const items = [];
  for (const match of body.matchAll(/<div class="ipCell"[\s\S]*?<div class="ipCellLabel2">[\s\S]*?<\/div>/g)) {
    const cell = match[0];
    const named = /<div class="ipCellLabel1"><a href="([^"]*)">([\s\S]*?)<\/a>/.exec(cell);
    const artist = /<div class="ipCellLabel2"><a [^>]*>([\s\S]*?)<\/a>/.exec(cell)?.[1];
    const art = /\/img\/a(\d+)_\d+\.jpg/.exec(cell)?.[1];
    if (named) {
      items.push({
        link: within(band, unescape(named[1])),
        title: textOf(named[2]),
        artist: artist ? textOf(artist) : null,
        imageUrl: art ? `${IMAGES}/a${art}_10.jpg` : null,
      });
    }
  }
  return items;
}

function listedReleases(body, band) {
  return (attribute(body, "data-client-items") ?? [])
    .filter((item) => RELEASES.includes(item.type) && typeof item.page_url === "string" && typeof item.title === "string")
    .map((item) => ({
      link: within(band, item.page_url),
      title: item.title,
      artist: item.artist ?? null,
      imageUrl: cover(item.art_id),
    }));
}

async function releasesOf(url, kind) {
  const { link, band, body } = await bandPage(url, kind);
  const home = await page(link.band);
  const found = new Map();
  for (const item of [
    ...gridReleases(body, link.band),
    ...listedReleases(body, link.band),
    ...indexReleases(home.body, link.band),
  ]) {
    if (!RELEASES.includes(item.link?.path) || found.has(item.link.url)) continue;
    found.set(item.link.url, {
      url: item.link.url,
      title: item.title,
      artists: [{ name: item.artist ?? band.name }],
      date: null,
      releaseType: item.link.path === "track" ? "single" : null,
      catalogNumber: null,
      role: kind === "artist" ? "author" : null,
      imageUrl: item.imageUrl,
    });
  }
  return { items: [...found.values()], next: null };
}

export default {
  async resolve({ url, kind }) {
    if (kind === "artist" || kind === "label") return resolveBand(url, kind);
    if (kind === "album") return resolveAlbum(url);
    if (kind === "song") return resolveSong(url);
    host.fail("unsupported", kind);
  },

  async releases({ url, kind }) {
    if (kind !== "artist" && kind !== "label") host.fail("unsupported", kind);
    return releasesOf(url, kind);
  },
};
