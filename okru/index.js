const MUSIC = "https://ok.ru/music";
const LINK = /^https?:\/\/(?:m\.)?ok\.ru\/music\/(artist|album|track)\/(\d+)\/?(?:[?#].*)?$/i;
const PATHS = { artist: ["artist"], album: ["album", "track"], song: ["track"] };
const COVER = /^https:\/\/vki999\.okcdn\.ru\/i\?r=[A-Za-z0-9_-]+$/;
const LOOSE_SONGS = "Другие песни";
const SINGLE = "Сингл";
const YEAR = /^\d{4}$/;
const ENTITIES = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: "\u00a0" };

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

function parseLink(url) {
  const match = LINK.exec(url ?? "");
  return match ? { path: match[1].toLowerCase(), url: `${MUSIC}/${match[1].toLowerCase()}/${match[2]}` } : null;
}

function locate(url, kind) {
  const link = parseLink(url);
  if (!link) host.fail("notFound", "No es un enlace de la música de ok.ru");
  if (!PATHS[kind].includes(link.path)) host.fail("kindMismatch", `El enlace es de ${link.path}`);
  return link;
}

function musicLink(href) {
  return parseLink(href?.startsWith("/") ? `https://ok.ru${href}` : href);
}

function failOnStatus(status) {
  if (status === 404 || status === 410) host.fail("notFound", `ok.ru ${status}`);
  if (status === 429) host.fail("rateLimited", "ok.ru pidió esperar");
  if (status >= 500) host.fail("unavailable", `ok.ru ${status}`);
  if (status !== 200) host.fail("badResponse", `ok.ru ${status}`);
}

async function fetchPage(url) {
  const response = await host.http.fetch({ url });
  failOnStatus(response.status);
  return response.body;
}

function blockOf(body, name) {
  const start = body.indexOf(`id="hook_Block_${name}"`);
  if (start < 0) host.fail("badResponse", "ok.ru no dio los datos de la página");
  return body.slice(start);
}

function header(block) {
  const first = block.indexOf('<div class="portlet">');
  const second = first < 0 ? -1 : block.indexOf('<div class="portlet', first + 1);
  return second < 0 ? block : block.slice(0, second);
}

function titleOf(head) {
  const title = /<h1 itemprop="name"[^>]*>([\s\S]*?)<\/h1>/.exec(head)?.[1];
  if (title === undefined) host.fail("badResponse", "ok.ru no dio los datos de la página");
  return textOf(title);
}

function imageOf(source) {
  const url = source === undefined ? null : unescape(source);
  return url && COVER.test(url) ? url : null;
}

function coverOf(body) {
  return imageOf(/<meta property="og:image" content="([^"]*)"/.exec(body)?.[1]);
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    host.fail("badResponse", "ok.ru no dio sus datos");
  }
}

function credit(href, name) {
  const link = musicLink(unescape(href));
  return { name: textOf(name), url: link?.path === "artist" ? link.url : null };
}

function headerCredits(head) {
  return [...head.matchAll(/<span itemprop="byArtist"[^>]*><a[^>]*href="([^"]*)"[^>]*><span itemprop="name">([\s\S]*?)<\/span>/g)].map(
    (match) => credit(match[1], match[2]),
  );
}

function yearOf(head) {
  const year = /itemprop="datePublished"[^>]*>([^<]*)</.exec(head)?.[1]?.trim();
  return year && YEAR.test(year) ? year : null;
}

function releaseTypeOf(label) {
  return label === SINGLE ? "single" : null;
}

function isLooseSongs(title, year) {
  return title === LOOSE_SONGS && year === null;
}

function seconds(duration) {
  const parts = (duration ?? "").trim().split(":");
  if (parts.length < 2 || parts.some((part) => !/^\d+$/.test(part))) return null;
  const total = parts.reduce((sum, part) => sum * 60 + Number(part), 0);
  return total > 0 ? total : null;
}

function songsOf(body) {
  const start = body.indexOf('<div class="portlet music-album-list">');
  if (start < 0) return [];
  const end = body.indexOf('<div class="portlet">', start + 1);
  const section = body.slice(start, end < 0 ? body.length : end);
  return section
    .split('<div class="track-with-cover"')
    .slice(1)
    .map((row) => {
      const title = /data-l="t,title"[^>]*href="([^"]*)"[^>]*><span itemprop="name">([\s\S]*?)<\/span>/.exec(row);
      const artists = [...row.matchAll(/class="track-with-cover_artist[^"]*"[^>]*href="([^"]*)"><span itemprop="name">([\s\S]*?)<\/span>/g)];
      const duration = /itemprop="duration"[^>]*>([^<]*)</.exec(row)?.[1];
      const image = /<img src="([^"]*)"[^>]*class="track-with-cover_img"/.exec(row)?.[1];
      const link = title ? musicLink(unescape(title[1])) : null;
      return link?.path === "track"
        ? {
            url: link.url,
            title: textOf(title[2]),
            artists: artists.map((match) => credit(match[1], match[2])),
            durationSec: seconds(duration),
            imageUrl: imageOf(image),
          }
        : null;
    })
    .filter((song) => song !== null);
}

async function albumPage(url) {
  const body = await fetchPage(url);
  const block = blockOf(body, "MusicAlbum");
  const head = header(block);
  const title = titleOf(head);
  const year = yearOf(head);
  return { body, block, head, title, year, loose: isLooseSongs(title, year) };
}

async function resolveAlbum(url) {
  const link = locate(url, "album");
  if (link.path === "track") return resolveSingle(link);
  const { body, block, head, title, year, loose } = await albumPage(link.url);
  if (loose) host.fail("unsupportedRelease", "Son las canciones sueltas de un artista, no un lanzamiento");
  return {
    kind: "album",
    url: link.url,
    title,
    artists: headerCredits(head),
    date: year,
    label: null,
    releaseType: releaseTypeOf(textOf(/__type">([\s\S]*?)<\/div>/.exec(head)?.[1] ?? "")),
    catalogNumber: null,
    barcode: null,
    imageUrl: coverOf(body),
    tracks: songsOf(block).map((song, index) => ({
      url: song.url,
      title: song.title,
      isrc: null,
      artists: song.artists,
      position: index + 1,
      disc: 1,
      durationSec: song.durationSec,
    })),
  };
}

function breadcrumbAlbum(body) {
  const data = /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/.exec(body)?.[1];
  if (data === undefined) return null;
  const items = parseJson(data).itemListElement ?? [];
  const album = items.map((element) => element.item).find((item) => musicLink(item?.["@id"])?.path === "album");
  return album ? { url: musicLink(album["@id"]).url, title: album.name } : null;
}

async function trackOf(link) {
  const body = await fetchPage(link.url);
  const head = header(blockOf(body, "MusicTrack"));
  const listed = breadcrumbAlbum(body);
  const album = listed ? await albumPage(listed.url) : null;
  const song = album ? songsOf(album.block).find((each) => each.url === link.url) : null;
  return {
    body,
    title: titleOf(head),
    artists: headerCredits(head),
    durationSec: song?.durationSec ?? null,
    album: album && !album.loose ? { url: listed.url, title: album.title } : null,
  };
}

async function resolveSingle(link) {
  const track = await trackOf(link);
  if (track.album) host.fail("kindMismatch", "Es una canción de un álbum");
  return {
    kind: "album",
    url: link.url,
    title: track.title,
    artists: track.artists,
    date: null,
    label: null,
    releaseType: "single",
    catalogNumber: null,
    barcode: null,
    imageUrl: coverOf(track.body),
    tracks: [
      {
        url: link.url,
        title: track.title,
        isrc: null,
        artists: track.artists,
        position: 1,
        disc: 1,
        durationSec: track.durationSec,
      },
    ],
  };
}

async function resolveSong(url) {
  const link = locate(url, "song");
  const track = await trackOf(link);
  return {
    kind: "song",
    url: link.url,
    title: track.title,
    artists: track.artists,
    date: null,
    durationSec: track.durationSec,
    album: track.album ?? { url: link.url, title: track.title },
  };
}

async function resolveArtist(url) {
  const link = locate(url, "artist");
  const body = await fetchPage(link.url);
  const head = header(blockOf(body, "MusicArtist"));
  return { kind: "artist", url: link.url, name: titleOf(head), imageUrl: coverOf(body) };
}

function sectionOf(body, name) {
  const start = body.indexOf(`portlet_h_name_t">${name}<`);
  if (start < 0) return "";
  const end = body.indexOf('<div class="portlet', start);
  return body.slice(start, end < 0 ? body.length : end);
}

function cardsOf(section) {
  return section
    .split('<div class="ugrid_i">')
    .slice(1)
    .map((card) => {
      const title = /class="caption album-title"><a[^>]*href="([^"]*)"[^>]*><span itemprop="name">([\s\S]*?)<\/span>/.exec(card);
      const artist = /itemprop="byArtist"[^>]*><a[^>]*><span itemprop="name">([\s\S]*?)<\/span>/.exec(card)?.[1];
      const details = [...card.matchAll(/additional-info_item[^>]*>([^<]*)</g)].map((match) => match[1].trim());
      const link = title ? musicLink(unescape(title[1])) : null;
      return link?.path === "album"
        ? {
            url: link.url,
            title: textOf(title[2]),
            artist: artist === undefined ? null : textOf(artist),
            year: details.find((detail) => YEAR.test(detail)) ?? null,
            single: details.includes(SINGLE),
            image: /<img src="([^"]*)"/.exec(card)?.[1],
          }
        : null;
    })
    .filter((card) => card !== null);
}

function releaseOf(card, role) {
  return {
    url: card.url,
    title: card.title,
    artists: card.artist === null ? [] : [{ name: card.artist }],
    date: card.year,
    releaseType: card.single ? "single" : null,
    catalogNumber: null,
    role,
    imageUrl: imageOf(card.image),
  };
}

async function singlesOf(group) {
  const { block } = await albumPage(group.url);
  return songsOf(block).map((song) => ({
    url: song.url,
    title: song.title,
    artists: song.artists.map((artist) => ({ name: artist.name })),
    date: null,
    releaseType: "single",
    catalogNumber: null,
    role: "author",
    imageUrl: song.imageUrl,
  }));
}

async function releasesOf(url, guests) {
  const link = locate(url, "artist");
  const body = blockOf(await fetchPage(link.url), "MusicArtist");
  const albums = cardsOf(sectionOf(body, "Альбомы"));
  const groups = albums.filter((card) => isLooseSongs(card.title, card.year));
  const found = new Map();
  const items = [
    ...albums.filter((card) => !groups.includes(card)).map((card) => releaseOf(card, "author")),
    ...(await Promise.all(groups.map(singlesOf))).flat(),
    ...(guests
      ? cardsOf(sectionOf(body, "Сборники"))
          .filter((card) => !isLooseSongs(card.title, card.year))
          .map((card) => releaseOf(card, "guest"))
      : []),
  ];
  for (const item of items) {
    if (!found.has(item.url)) found.set(item.url, item);
  }
  return { items: [...found.values()], next: null };
}

export default {
  async resolve({ url, kind }) {
    if (kind === "artist") return resolveArtist(url);
    if (kind === "album") return resolveAlbum(url);
    if (kind === "song") return resolveSong(url);
    host.fail("unsupported", kind);
  },

  async releases({ url, kind, guests }) {
    if (kind !== "artist") host.fail("unsupported", kind);
    return releasesOf(url, guests === true);
  },
};
