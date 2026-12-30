const MUSIC = "https://music.youtube.com";
const WEB = "https://www.youtube.com";
const CLIENTS = {
  music: { origin: MUSIC, client: { clientName: "WEB_REMIX", clientVersion: "1.20261213.16.00", hl: "en" } },
  web: { origin: WEB, client: { clientName: "WEB", clientVersion: "2.20261222.00.00", hl: "en" } },
};
const SEARCH_KINDS = ["artist", "album", "song"];
const SEARCH_PARAMS = {
  artist: "EgWKAQIgAWoQEAkQBRADEAQQChAQEBUQEQ%3D%3D",
  album: "EgWKAQIYAWoQEAkQBRADEAQQChAQEBUQEQ%3D%3D",
  song: "EgWKAQIIAWoQEAkQBRADEAQQChAQEBUQEQ%3D%3D",
};
const DISCOGRAPHY = ["ggMIegYIARoCAQI%3D", "ggMIegYIAhoCAQI%3D"];
const RELEASE_TYPES = { Album: "album", Single: "single", EP: "ep" };
const PATHS = { artist: ["artist", "handle"], album: ["album", "list", "song"], song: ["song"] };
const LINK = /^https?:\/\/(?:(?:www|m|music)\.)?youtube\.com(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i;
const SHORT = /^https?:\/\/youtu\.be\/([A-Za-z0-9_-]{11})\/?(?:[?#].*)?$/i;
const VIDEO = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
const ALBUM = /^MPREb_[A-Za-z0-9_-]+$/;
const LIST = /^[A-Za-z0-9_-]+$/;
const HANDLE = /^@[A-Za-z0-9._-]+$/;
const SONG = "MUSIC_VIDEO_TYPE_ATV";
const VIDEO_OF_SONG = "MUSIC_VIDEO_TYPE_OMV";
const ALBUM_PAGE = "MUSIC_PAGE_TYPE_ALBUM";
const RELEASED = /^Released on: (\d{4}-\d{2}-\d{2})$/m;
const DAY = /^(\d{4}-\d{2}-\d{2})/;
const YEAR = /^\d{4}$/;
const DURATION = /^\d+(?::\d{2}){1,2}$/;
const PICTURE = /^(https:\/\/(?:yt3|lh3)\.googleusercontent\.com\/(?:ytc\/)?[A-Za-z0-9_-]+)=[A-Za-z0-9-]+$/;
const FRAME = /^https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\//;
const NO_DATA = "YouTube no dio los datos";

function channel(id) {
  return `${MUSIC}/channel/${id}`;
}

function songUrl(id) {
  return `${MUSIC}/watch?v=${id}`;
}

function albumUrl(id) {
  return `${MUSIC}/browse/${id}`;
}

function param(query, name) {
  for (const pair of (query ?? "").split("&")) {
    const [key, value] = pair.split("=");
    if (key === name) return decodeURIComponent(value ?? "");
  }
  return null;
}

function pathLink(parts, query) {
  const [first, second] = parts;
  if (first === "watch" && VIDEO.test(param(query, "v") ?? "")) return { path: "song", id: param(query, "v") };
  if (first === "playlist" && LIST.test(param(query, "list") ?? "")) return { path: "list", id: param(query, "list") };
  if ((first === "channel" || first === "browse") && CHANNEL.test(second ?? "")) return { path: "artist", id: second };
  if (first === "browse" && ALBUM.test(second ?? "")) return { path: "album", id: second };
  if (HANDLE.test(first ?? "")) return { path: "handle", id: first };
  return null;
}

function linkOf(url) {
  const short = SHORT.exec(url ?? "");
  if (short) return { path: "song", id: short[1] };
  const match = LINK.exec(url ?? "");
  if (!match) return null;
  return pathLink((match[1] ?? "").split("/").filter(Boolean), match[2]);
}

function expected(url, kind) {
  if (!PATHS[kind]) host.fail("unsupported", kind);
  const link = linkOf(url);
  if (!link) host.fail("notFound", "No es un enlace de YouTube");
  if (!PATHS[kind].includes(link.path)) host.fail("kindMismatch", `El enlace es de ${link.path}`);
  return link;
}

function failOnStatus(status) {
  if (status === 404) host.fail("notFound", `YouTube ${status}`);
  if (status === 429) host.fail("rateLimited", "YouTube pidió esperar");
  if (status >= 500) host.fail("unavailable", `YouTube ${status}`);
  if (status !== 200) host.fail("badResponse", `YouTube ${status}`);
}

function parsedJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function ask(endpoint, fields, clientName = "music", visitor = null) {
  const { origin, client } = CLIENTS[clientName];
  const response = await host.http.fetch({
    method: "POST",
    url: `${origin}/youtubei/v1/${endpoint}?prettyPrint=false`,
    headers: {
      "content-type": "application/json",
      origin,
      referer: `${origin}/`,
      ...(visitor === null ? {} : { "x-goog-visitor-id": visitor }),
    },
    body: JSON.stringify({ context: { client }, ...fields }),
  });
  failOnStatus(response.status);
  const answer = parsedJson(response.body);
  if (answer === null || typeof answer !== "object") host.fail("badResponse", NO_DATA);
  return answer;
}

function runsOf(text) {
  return Array.isArray(text?.runs) ? text.runs : [];
}

function textOf(text) {
  const joined = runsOf(text)
    .map((run) => run.text ?? "")
    .join("")
    .trim();
  return joined === "" ? null : joined;
}

function browseIdOf(run) {
  return run?.navigationEndpoint?.browseEndpoint?.browseId ?? null;
}

function creditsOf(runs) {
  return runs
    .filter((run) => CHANNEL.test(browseIdOf(run) ?? ""))
    .map((run) => ({ name: run.text.trim(), url: channel(browseIdOf(run)) }));
}

function albumOfRuns(runs) {
  const run = runs.find((candidate) => ALBUM.test(browseIdOf(candidate) ?? ""));
  return run ? { url: albumUrl(browseIdOf(run)), title: run.text.trim() } : null;
}

function yearOf(runs) {
  return runs.map((run) => run.text?.trim()).find((text) => YEAR.test(text ?? "")) ?? null;
}

function releaseTypeOf(runs) {
  return RELEASE_TYPES[runs[0]?.text?.trim()] ?? null;
}

function pictureOf(thumbnails) {
  const url = Array.isArray(thumbnails) ? thumbnails[thumbnails.length - 1]?.url : null;
  const picture = PICTURE.exec(url ?? "");
  if (picture) return `${picture[1]}=w544-h544-p-l90-rj`;
  return FRAME.test(url ?? "") ? url : null;
}

function thumbnailsOf(renderer) {
  return renderer?.musicThumbnailRenderer?.thumbnail?.thumbnails;
}

function secondsOf(text) {
  if (!DURATION.test(text ?? "")) return null;
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

function columnsOf(row) {
  return (row.flexColumns ?? []).map((column) => column.musicResponsiveListItemFlexColumnRenderer?.text);
}

function durationOf(row) {
  return secondsOf(textOf(row.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text));
}

function videoTypeOf(endpoint) {
  return endpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType ?? null;
}

function rowVideoTypeOf(row) {
  return videoTypeOf(row.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint);
}

function rowsOf(value) {
  const rows = [];
  const walk = (node) => {
    if (node === null || typeof node !== "object") return;
    if (node.musicResponsiveListItemRenderer) {
      rows.push(node.musicResponsiveListItemRenderer);
      return;
    }
    for (const child of Object.values(node)) walk(child);
  };
  walk(value);
  return rows;
}

function headerOf(page) {
  return Object.values(page.header ?? {})[0] ?? null;
}

function musicIdOf(page, name) {
  for (const row of rowsOf(page.contents)) {
    for (const column of columnsOf(row)) {
      const run = runsOf(column).find((candidate) => candidate.text === name && CHANNEL.test(browseIdOf(candidate) ?? ""));
      if (run) return browseIdOf(run);
    }
  }
  return null;
}

async function artistIdOf(link) {
  if (link.path === "artist") return link.id;
  const answer = await ask("navigation/resolve_url", { url: `${MUSIC}/${link.id}` });
  const id = answer.endpoint?.browseEndpoint?.browseId;
  if (!CHANNEL.test(id ?? "")) host.fail("notFound", "YouTube no tiene ese canal");
  return id;
}

async function resolveArtist(link) {
  const id = await artistIdOf(link);
  const page = await ask("browse", { browseId: id });
  const header = headerOf(page);
  const name = textOf(header?.title);
  if (name === null) host.fail("badResponse", NO_DATA);
  const picture = thumbnailsOf(header.thumbnail ?? header.foregroundThumbnail);
  return { kind: "artist", url: channel(musicIdOf(page, name) ?? id), name, imageUrl: pictureOf(picture) };
}

async function albumIdOf(link) {
  if (link.path === "album") return link.id;
  const answer = await ask("navigation/resolve_url", { url: `${MUSIC}/playlist?list=${link.id}` });
  const browse = answer.endpoint?.browseEndpoint;
  const page = browse?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
  if (page !== ALBUM_PAGE || !ALBUM.test(browse.browseId ?? "")) {
    host.fail("unsupportedRelease", "Es una lista de reproducción, no un lanzamiento");
  }
  return browse.browseId;
}

function albumHeaderOf(page) {
  const tab = page.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content;
  const header = tab?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer;
  if (!header) host.fail("badResponse", NO_DATA);
  return header;
}

function trackOf(row, albumArtists) {
  const [title, credits] = columnsOf(row);
  const artists = creditsOf(runsOf(credits));
  const id = row.playlistItemData?.videoId;
  if (!VIDEO.test(id ?? "")) host.fail("unsupportedRelease", "YouTube Music no da todas las canciones de este álbum");
  return {
    id,
    setId: row.playlistItemData?.playlistSetVideoId ?? null,
    type: rowVideoTypeOf(row),
    url: songUrl(id),
    title: textOf(title),
    isrc: null,
    artists: artists.length ? artists : albumArtists,
    position: Number(textOf(row.index)),
    disc: null,
    durationSec: durationOf(row),
  };
}

async function audioTracksOf(page) {
  const list = param(page.microformat?.microformatDataRenderer?.urlCanonical?.split("?")[1], "list");
  if (!LIST.test(list ?? "")) return new Map();
  const playlist = await ask("browse", { browseId: `VL${list}` });
  return new Map(
    rowsOf(playlist.contents?.twoColumnBrowseResultsRenderer?.secondaryContents)
      .filter((row) => rowVideoTypeOf(row) === SONG && row.playlistItemData?.playlistSetVideoId)
      .map((row) => [row.playlistItemData.playlistSetVideoId, { id: row.playlistItemData.videoId, durationSec: durationOf(row) }]),
  );
}

function withAudio(track, audio) {
  const found = track.type === SONG ? null : audio.get(track.setId);
  const { id, setId, type, ...kept } = track;
  if (!found) return { id, ...kept };
  return { ...kept, id: found.id, url: songUrl(found.id), durationSec: found.durationSec ?? kept.durationSec };
}

async function videoOf(id) {
  const page = await ask("player", { videoId: id }, "web");
  const details = page.videoDetails;
  if (!details) host.fail("badResponse", NO_DATA);
  const seconds = Number(details.lengthSeconds);
  return {
    released: RELEASED.exec(details.shortDescription ?? "")?.[1] ?? null,
    published: DAY.exec(page.microformat?.playerMicroformatRenderer?.publishDate ?? "")?.[1] ?? null,
    durationSec: Number.isInteger(seconds) && seconds > 0 ? seconds : null,
    imageUrl: pictureOf(details.thumbnail?.thumbnails),
  };
}

async function resolveRelease(link) {
  const id = await albumIdOf(link);
  const page = await ask("browse", { browseId: id });
  const header = albumHeaderOf(page);
  const artists = creditsOf(runsOf(header.straplineTextOne));
  const section = page.contents.twoColumnBrowseResultsRenderer.secondaryContents;
  const rows = rowsOf(section).map((row) => trackOf(row, artists));
  if (rows.length === 0) host.fail("unsupportedRelease", "YouTube Music no da las canciones de este álbum");
  const audio = rows.some((track) => track.type !== SONG) ? await audioTracksOf(page) : new Map();
  const tracks = rows.map((track) => withAudio(track, audio));
  const subtitle = runsOf(header.subtitle);
  const first = await videoOf(tracks[0].id);
  return {
    kind: "album",
    url: albumUrl(id),
    title: textOf(header.title),
    artists,
    date: first.released ?? yearOf(subtitle),
    label: null,
    releaseType: releaseTypeOf(subtitle),
    catalogNumber: null,
    barcode: null,
    imageUrl: pictureOf(thumbnailsOf(header.thumbnail)),
    tracks: tracks.map(({ id: _, ...track }) => track),
  };
}

async function watchOf(id) {
  const page = await ask("next", { videoId: id, isAudioOnly: true });
  const tab = page.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs?.[0];
  const item = tab?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents?.[0]?.playlistPanelVideoRenderer;
  const title = textOf(item?.title);
  if (title === null) host.fail("notFound", "YouTube no tiene ese video");
  const runs = runsOf(item.longBylineText);
  return { title, artists: creditsOf(runs), album: albumOfRuns(runs), year: yearOf(runs), type: videoTypeOf(item.navigationEndpoint) };
}

async function searchRows(fields) {
  const page = await ask("search", fields);
  const sections = page.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  const shelf = page.continuationContents?.musicShelfContinuation ?? sections.find((section) => section.musicShelfRenderer)?.musicShelfRenderer;
  return {
    rows: rowsOf(shelf?.contents),
    next: shelf?.continuations?.[0]?.nextContinuationData?.continuation ?? null,
  };
}

function sameName(left, right) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

async function songOfVideo(watch) {
  const query = [watch.title, ...watch.artists.map((artist) => artist.name)].join(" ");
  const { rows } = await searchRows({ query, params: SEARCH_PARAMS.song });
  const urls = new Set(watch.artists.map((artist) => artist.url));
  for (const row of rows) {
    const [title, credits] = columnsOf(row);
    const id = row.playlistItemData?.videoId;
    if (!VIDEO.test(id ?? "") || !sameName(textOf(title) ?? "", watch.title)) continue;
    if (creditsOf(runsOf(credits)).some((artist) => urls.has(artist.url))) return id;
  }
  return null;
}

async function songFor(link) {
  const watch = await watchOf(link.id);
  const paired = watch.type === VIDEO_OF_SONG ? await songOfVideo(watch) : null;
  const id = paired ?? link.id;
  const known = paired === null ? watch : await watchOf(paired);
  const video = await videoOf(id);
  const ofMusic = known.type === SONG && known.album !== null;
  if (known.artists.length === 0) host.fail("badResponse", NO_DATA);
  return {
    song: {
      kind: "song",
      url: songUrl(id),
      title: known.title,
      artists: known.artists,
      date: ofMusic ? (video.released ?? known.year) : video.published,
      durationSec: video.durationSec,
      album: ofMusic ? known.album : { url: songUrl(id), title: known.title },
    },
    imageUrl: video.imageUrl,
  };
}

async function resolveSong(link) {
  return (await songFor(link)).song;
}

async function resolveAlbum(link) {
  if (link.path !== "song") return resolveRelease(link);
  const { song, imageUrl } = await songFor(link);
  if (song.album.url !== song.url) host.fail("kindMismatch", "Es una canción de un álbum de YouTube Music");
  return {
    kind: "album",
    url: song.url,
    title: song.title,
    artists: song.artists,
    date: song.date,
    label: null,
    releaseType: "single",
    catalogNumber: null,
    barcode: null,
    imageUrl,
    tracks: [{ url: song.url, title: song.title, isrc: null, artists: song.artists, position: 1, disc: null, durationSec: song.durationSec }],
  };
}

const RESOLVERS = { artist: resolveArtist, album: resolveAlbum, song: resolveSong };

function searchItem(kind, row) {
  const [title, details] = columnsOf(row);
  const runs = runsOf(details);
  const imageUrl = pictureOf(thumbnailsOf(row.thumbnail));
  const browseId = row.navigationEndpoint?.browseEndpoint?.browseId ?? "";
  if (kind === "artist") {
    return CHANNEL.test(browseId) ? { kind, url: channel(browseId), name: textOf(title), imageUrl } : null;
  }
  if (kind === "album") {
    if (!ALBUM.test(browseId)) return null;
    return {
      kind,
      url: albumUrl(browseId),
      title: textOf(title),
      artists: creditsOf(runs),
      releaseType: releaseTypeOf(runs),
      trackCount: null,
      imageUrl,
    };
  }
  const id = row.playlistItemData?.videoId;
  if (!VIDEO.test(id ?? "")) return null;
  return { kind, url: songUrl(id), title: textOf(title), artists: creditsOf(runs), album: albumOfRuns(runs), imageUrl };
}

async function searchKind(kind, query, cursor) {
  const fields = cursor ? { continuation: cursor } : { query, params: SEARCH_PARAMS[kind] };
  const { rows, next } = await searchRows(fields);
  return { items: rows.map((row) => searchItem(kind, row)).filter(Boolean), next };
}

function interleave(lists) {
  const items = [];
  for (let index = 0; lists.some((list) => index < list.length); index += 1) {
    for (const list of lists) if (index < list.length) items.push(list[index]);
  }
  return items;
}

function pendingOf(cursor) {
  const fresh = Object.fromEntries(SEARCH_KINDS.map((kind) => [kind, null]));
  const parsed = cursor ? parsedJson(cursor) : null;
  if (parsed === null || typeof parsed !== "object") return fresh;
  const pending = Object.fromEntries(
    SEARCH_KINDS.filter((kind) => typeof parsed[kind] === "string").map((kind) => [kind, parsed[kind]]),
  );
  return Object.keys(pending).length ? pending : fresh;
}

async function searchAll(query, cursor) {
  const pending = pendingOf(cursor);
  const lists = [];
  const next = {};
  for (const kind of SEARCH_KINDS) {
    if (!(kind in pending)) continue;
    const page = await searchKind(kind, query, pending[kind]);
    lists.push(page.items);
    if (page.next) next[kind] = page.next;
  }
  return { items: interleave(lists), next: Object.keys(next).length ? JSON.stringify(next) : null };
}

function releaseOf(item) {
  const browseId = item.navigationEndpoint?.browseEndpoint?.browseId ?? "";
  if (!ALBUM.test(browseId)) return null;
  const subtitle = runsOf(item.subtitle);
  return {
    url: albumUrl(browseId),
    title: textOf(item.title),
    date: yearOf(subtitle),
    releaseType: releaseTypeOf(subtitle),
    catalogNumber: null,
    role: null,
    imageUrl: pictureOf(thumbnailsOf(item.thumbnailRenderer)),
  };
}

function continuationOf(grid) {
  const token = grid?.continuations?.[0]?.nextContinuationData?.continuation;
  return typeof token === "string" ? token : null;
}

async function discographyOf(id, params) {
  const page = await ask("browse", { browseId: `MPAD${id}`, params });
  const visitor = typeof page.responseContext?.visitorData === "string" ? page.responseContext.visitorData : null;
  const content = page.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content;
  let grid = content?.sectionListRenderer?.contents?.[0]?.gridRenderer;
  const items = [...(grid?.items ?? [])];
  for (let token = continuationOf(grid); token !== null; token = continuationOf(grid)) {
    grid = (await ask("browse", { continuation: token }, "music", visitor)).continuationContents?.gridContinuation;
    items.push(...(grid?.items ?? []));
  }
  return items.map((item) => releaseOf(item.musicTwoRowItemRenderer ?? {})).filter(Boolean);
}

export default {
  async resolve({ url, kind }) {
    const link = expected(url, kind);
    return RESOLVERS[kind](link);
  },

  async search({ query, kind, cursor }) {
    if (!kind) return searchAll(query, cursor);
    if (!SEARCH_PARAMS[kind]) host.fail("unsupported", kind);
    return searchKind(kind, query, cursor);
  },

  async releases({ url, kind }) {
    if (kind !== "artist") host.fail("unsupported", kind);
    const id = await artistIdOf(expected(url, kind));
    const items = [];
    for (const params of DISCOGRAPHY) items.push(...(await discographyOf(id, params)));
    return { items, next: null };
  },
};
