const AUDIO_EXTENSION = /\.(mp3|flac|m4a|mp4|aac|ogg|oga|opus|wav|wma|webm|mka|aiff?|alac)$/i;
const DOWNLOAD_SITE =
  /^\s*\[?(?:y2mate\.(?:com|is)|savefrom\.net|ytmp3\.cc|yt2mp3\.info|mp3juices\.cc|flvto\.biz|onlymp3\.(?:to|co)|ssyoutube\.com|notube\.(?:net|io))\]?\s*[-–_]\s*/i;
const BITRATE = /[\s_-]*[[(]?\d{2,3}\s?k(?:bps)?[\])]?\s*$/i;
const YOUTUBE_ID = /\s*\[[A-Za-z0-9_-]{11}\]\s*$/;
const TRACK = /^(\d{1,3})\s*(?:[.)]\s*|\s+-\s+)|^(0\d)\s+/;
const GROUP = /\s*(?:\(([^()]*)\)|\[([^[\]]*)\]|【([^【】]*)】|\{([^{}]*)\})\s*/g;
const QUOTED = /^(.*?)\s*[「『]([^」』]+)[」』]\s*(.*)$/;
const SEPARATOR = /\s+[-–—]\s+|\s*[｜|]\s*/;
const FEATURED_IN_TITLE = /\s+(?:ft\.?|feat\.?|featuring)\s+([^()[\]【】{}]+?)(?=\s*[([【{]|$)/i;
const FEATURED_IN_ARTIST = /\s+(?:ft\.?|feat\.?|featuring|with)\s+/i;
const ARTIST_LIST = /\s*,\s*|\s+&\s+|\s+[x×]\s+/i;
const NOISE = new Set([
  "official", "oficial", "officiel", "music", "musical", "video", "vídeo", "videoclip", "clip",
  "audio", "lyrics", "lyric", "letra", "letras", "hd", "hq", "4k", "8k", "1080p", "720p",
  "upgrade", "visualizer", "visualiser", "mv", "m/v", "pv", "公式", "オフィシャル",
  "ミュージックビデオ", "歌詞", "字幕",
]);
const NOISE_MARKERS = new Set(["official", "oficial", "officiel", "mv", "lyrics", "letra", "hd", "4k", "公式", "visualizer"]);
const VERSIONS = [
  [/sped\s*up|speed\s*up|nightcore/i, "sped up"],
  [/slowed/i, "slowed"],
  [/remix/i, "remix"],
  [/\blive\b|en vivo|ao vivo/i, "live"],
  [/\bcover\b|歌ってみた/i, "cover"],
  [/acoustic|acústic/i, "acoustic"],
  [/instrumental|karaoke/i, "instrumental"],
];

function tokensOf(text) {
  return text.toLowerCase().split(/[\s/]+/).filter((token) => token !== "");
}

function isNoise(text) {
  const tokens = tokensOf(text);
  return tokens.length > 0 && tokens.every((token) => NOISE.has(token));
}

function spaced(text) {
  return text.replace(/\s+/g, " ").trim();
}

function withoutEdges(text) {
  return spaced(text).replace(/^[\s\-–—|｜]+|[\s\-–—|｜]+$/g, "");
}

function strip(text, pattern) {
  let current = text;
  let previous = null;
  while (current !== previous) {
    previous = current;
    current = current.replace(pattern, "");
  }
  return current;
}

function withoutNoiseGroups(text) {
  return spaced(
    text.replace(GROUP, (whole, ...groups) => (isNoise(groups.slice(0, 4).find((group) => group !== undefined)) ? " " : whole)),
  );
}

function withoutTrailingNoise(title) {
  const tokens = title.split(" ");
  let end = tokens.length;
  while (end > 1 && NOISE.has(tokens[end - 1].toLowerCase())) {
    end -= 1;
  }
  const trailing = tokens.slice(end).map((token) => token.toLowerCase());
  return trailing.some((token) => NOISE_MARKERS.has(token)) ? tokens.slice(0, end).join(" ") : title;
}

function creditsOf(part) {
  return part.split(FEATURED_IN_ARTIST).map(withoutEdges).filter((name) => name !== "");
}

function withListed(credits) {
  return credits.flatMap((credit) => {
    const listed = credit.split(ARTIST_LIST).map(withoutEdges).filter((name) => name !== "");
    return listed.length > 1 ? [credit, ...listed] : [credit];
  });
}

function versionsOf(title) {
  return [...new Set(VERSIONS.filter(([pattern]) => pattern.test(title)).map(([, version]) => version))];
}

function parts(text) {
  const quoted = QUOTED.exec(text);
  if (quoted) {
    return { artist: withoutEdges(quoted[1]) || withoutEdges(quoted[3]), title: withoutEdges(quoted[2]) };
  }
  const match = SEPARATOR.exec(text);
  if (!match) {
    return { artist: "", title: text };
  }
  return { artist: text.slice(0, match.index), title: text.slice(match.index + match[0].length) };
}

function titledFrom(text) {
  const cleanTitle = withoutTrailingNoise(withoutEdges(text));
  const featured = FEATURED_IN_TITLE.exec(cleanTitle);
  return {
    title: withoutEdges(featured ? cleanTitle.slice(0, featured.index) + cleanTitle.slice(featured.index + featured[0].length) : cleanTitle),
    guests: featured ? creditsOf(featured[1]) : [],
  };
}

function namedBy(text) {
  const { artist, title } = parts(withoutNoiseGroups(text));
  const titled = titledFrom(title);
  return { title: titled.title, credits: [...creditsOf(artist), ...titled.guests] };
}

function bareName(fileName) {
  return fileName.split(/[\\/]/).pop().replace(AUDIO_EXTENSION, "");
}

function fileNamed(fileName) {
  let text = bareName(fileName);
  text = text.replace(DOWNLOAD_SITE, "");
  text = strip(text, BITRATE);
  text = strip(text, YOUTUBE_ID);
  if (!text.includes(" ")) {
    text = text.replace(/_/g, " ");
  }
  text = spaced(text);
  const track = TRACK.exec(text);
  if (track) {
    text = text.slice(track[0].length);
  }
  const { title, credits } = namedBy(text);
  return { credits, title, track: track ? Number(track[1] ?? track[2]) : null };
}

export function fromFileName(fileName) {
  const { credits, title, track } = fileNamed(fileName);
  return { artists: withListed(credits), title, track, versions: versionsOf(title) };
}

const ORIGINAL_MIX = /\s*(?:[([]\s*original mix\s*[)\]]|-\s*original mix\s*$)/gi;
const FEATURED_GROUP = /\s*(?:[([]\s*(?:feat\.?|ft\.?|featuring|with)\s[^()[\]]*[)\]]|-\s*(?:feat\.?|ft\.?|featuring)\s.*$)/gi;

function wordsOf(text) {
  return text
    .normalize("NFD")
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((word) => word !== "")
    .join(" ");
}

function titleKey(title) {
  return wordsOf(title.replace(FEATURED_GROUP, "").replace(ORIGINAL_MIX, ""));
}

function sameCredit(one, other) {
  return one !== "" && other !== "" && (` ${one} `.includes(` ${other} `) || ` ${other} `.includes(` ${one} `));
}

function isAudio(file) {
  return AUDIO_EXTENSION.test(file.path);
}

const WINDOW = 32 * 1024;
const READ_LIMIT = 512 * 1024;
const TEXT_LIMIT = 64 * 1024;
const NOTHING = new Uint8Array(0);

function joined(pieces) {
  const whole = new Uint8Array(pieces.reduce((length, piece) => length + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole;
}

function sourceOf(size, load) {
  let start = 0;
  let held = NOTHING;
  return {
    size,
    async bytes(offset, length) {
      const wanted = Math.max(0, Math.min(length, size - offset));
      if (offset < start || offset + wanted > start + held.length) {
        held = await load(offset, Math.min(Math.max(wanted, WINDOW), size - offset));
        start = offset;
      }
      return held.subarray(offset - start, offset - start + wanted);
    },
  };
}

function fileSource(file) {
  return sourceOf(file.size, async (offset, length) => {
    const pieces = [];
    for (let done = 0; done < length; done += READ_LIMIT) {
      pieces.push(
        await host.files.read({
          folder: file.folder,
          path: file.path,
          offset: offset + done,
          length: Math.min(READ_LIMIT, length - done),
        }),
      );
    }
    return pieces.length === 1 ? pieces[0] : joined(pieces);
  });
}

function memorySource(held) {
  return sourceOf(held.length, async (offset, length) => held.subarray(offset, offset + length));
}

function rangedSource(source, ranges) {
  const size = ranges.reduce((length, range) => length + range.length, 0);
  return sourceOf(size, async (offset, length) => {
    const pieces = [];
    let before = 0;
    for (const range of ranges) {
      const from = Math.max(offset, before);
      const to = Math.min(offset + length, before + range.length);
      if (from < to) {
        pieces.push(await source.bytes(range.offset + from - before, to - from));
      }
      before += range.length;
    }
    return joined(pieces);
  });
}

function unsigned(bytes, offset, width) {
  let value = 0;
  for (let at = offset; at < offset + width; at += 1) {
    value = value * 256 + (bytes[at] ?? 0);
  }
  return value;
}

function little(bytes, offset, width) {
  let value = 0;
  for (let at = offset + width - 1; at >= offset; at -= 1) {
    value = value * 256 + (bytes[at] ?? 0);
  }
  return value;
}

function ascii(bytes, offset, length) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function latin1(bytes) {
  let text = "";
  for (const byte of bytes) {
    text += String.fromCharCode(byte);
  }
  return text;
}

function utf8(bytes) {
  try {
    return decodeURIComponent(Array.from(bytes, (byte) => `%${byte.toString(16).padStart(2, "0")}`).join(""));
  } catch {
    return null;
  }
}

function utf16(bytes, bigEndian) {
  let text = "";
  for (let at = 0; at + 1 < bytes.length; at += 2) {
    text += String.fromCharCode(bigEndian ? unsigned(bytes, at, 2) : little(bytes, at, 2));
  }
  return text;
}

function guessed(bytes) {
  return utf8(bytes) ?? latin1(bytes);
}

function decoded(encoding, bytes) {
  if (encoding === 1) {
    return utf16(bytes.subarray(2), bytes[0] === 0xfe);
  }
  if (encoding === 2) {
    return utf16(bytes, true);
  }
  return guessed(bytes);
}

function valuesOf(text) {
  return text.split("\0").map((value) => spaced(value.replace(/﻿/g, ""))).filter((value) => value !== "");
}

function numberOf(text) {
  const number = Number.parseInt(text ?? "", 10);
  return number > 0 ? number : null;
}

function tagsFrom(fields) {
  const first = (name) => fields[name]?.[0] ?? null;
  return {
    title: first("title"),
    artists: fields.artist ?? [],
    album: first("album"),
    albumArtists: fields.albumArtist ?? [],
    position: numberOf(first("track")),
    disc: numberOf(first("disc")),
    links: fields.link ?? [],
    albumLinks: fields.albumLink ?? [],
  };
}

const OWN_FIELDS = { SPLURIFAI_SONG: "link", SPLURIFAI_ALBUM: "albumLink" };

const CUSTOM_FRAME = "TXXX";

function add(fields, name, values) {
  if (values.length > 0) {
    fields[name] = [...(fields[name] ?? []), ...values];
  }
}

const ID3_FRAMES = {
  TIT2: "title", TPE1: "artist", TALB: "album", TPE2: "albumArtist", TRCK: "track", TPOS: "disc",
  TT2: "title", TP1: "artist", TAL: "album", TP2: "albumArtist", TRK: "track", TPA: "disc",
};

function syncsafe(bytes, offset) {
  return [0, 1, 2, 3].reduce((value, at) => value * 128 + (bytes[offset + at] & 127), 0);
}

function synchronised(bytes) {
  return bytes.filter((byte, at) => !(byte === 0 && bytes[at - 1] === 0xff));
}

function frameText(version, flags, body) {
  if (version === 3) {
    return flags & 0xc0 ? NOTHING : body.subarray(flags & 0x20 ? 1 : 0);
  }
  if (version !== 4) {
    return body;
  }
  if (flags & 0x0c) {
    return NOTHING;
  }
  const plain = body.subarray((flags & 0x40 ? 1 : 0) + (flags & 0x01 ? 4 : 0));
  return flags & 0x02 ? synchronised(plain) : plain;
}

async function framesOf(source, version, from, end) {
  const fields = {};
  const header = version === 2 ? 6 : 10;
  let at = from;
  while (at + header <= end) {
    const bytes = await source.bytes(at, header);
    const id = ascii(bytes, 0, version === 2 ? 3 : 4);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = version === 2 ? unsigned(bytes, 3, 3) : version === 4 ? syncsafe(bytes, 4) : unsigned(bytes, 4, 4);
    const flags = version === 2 ? 0 : bytes[9];
    const name = ID3_FRAMES[id];
    if (name !== undefined) {
      const body = frameText(version, flags, await source.bytes(at + header, Math.min(size, TEXT_LIMIT)));
      add(fields, name, valuesOf(decoded(body[0], body.subarray(1))));
    }
    if (id === CUSTOM_FRAME) {
      const body = frameText(version, flags, await source.bytes(at + header, Math.min(size, TEXT_LIMIT)));
      const [described, ...values] = valuesOf(decoded(body[0], body.subarray(1)));
      add(fields, OWN_FIELDS[described] ?? "custom", values);
    }
    at += header + size;
  }
  return fields;
}

function extendedLength(version, bytes) {
  return version === 4 ? syncsafe(bytes, 0) : 4 + unsigned(bytes, 0, 4);
}

async function id3Of(source) {
  const head = await source.bytes(0, 10);
  if (ascii(head, 0, 3) !== "ID3") {
    return { fields: {}, end: 0 };
  }
  const version = head[3];
  const flags = head[5];
  const size = syncsafe(head, 6);
  const end = 10 + size + (version === 4 && flags & 0x10 ? 10 : 0);
  const whole = version < 4 && (flags & 0x80) !== 0;
  const body = whole ? memorySource(synchronised(await source.bytes(10, Math.min(size, READ_LIMIT)))) : source;
  const start = whole ? 0 : 10;
  const limit = whole ? body.size : Math.min(10 + size, source.size);
  const skipped = version > 2 && flags & 0x40 ? extendedLength(version, await body.bytes(start, 4)) : 0;
  return { fields: await framesOf(body, version, start + skipped, limit), end };
}

async function id3v1Of(source) {
  const tail = source.size < 128 ? NOTHING : await source.bytes(source.size - 128, 128);
  if (ascii(tail, 0, 3) !== "TAG") {
    return { fields: {}, length: 0 };
  }
  const fields = {};
  const field = (offset) => valuesOf(guessed(tail.subarray(offset, offset + 30)).split("\0")[0]);
  add(fields, "title", field(3));
  add(fields, "artist", field(33));
  add(fields, "album", field(63));
  add(fields, "track", tail[125] === 0 && tail[126] > 0 ? [String(tail[126])] : []);
  return { fields, length: 128 };
}

const BIT_RATES = {
  "1-1": [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  "1-2": [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  "1-3": [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2-1": [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  "2-2": [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  "2-3": [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const SAMPLE_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function mpegFrame(bytes, at) {
  if (bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) return null;
  const version = (bytes[at + 1] >> 3) & 3;
  const layer = 4 - ((bytes[at + 1] >> 1) & 3);
  const bitRate = BIT_RATES[`${version === 3 ? 1 : 2}-${layer}`]?.[(bytes[at + 2] >> 4) - 1] * 1000;
  const sampleRate = SAMPLE_RATES[version]?.[(bytes[at + 2] >> 2) & 3];
  if (!bitRate || !sampleRate) return null;
  const samples = layer === 1 ? 384 : layer === 3 && version !== 3 ? 576 : 1152;
  const padding = (bytes[at + 2] >> 1) & 1;
  const length =
    layer === 1
      ? (Math.floor((12 * bitRate) / sampleRate) + padding) * 4
      : Math.floor(((samples / 8) * bitRate) / sampleRate) + padding;
  const mono = bytes[at + 3] >> 6 === 3;
  const side = version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17;
  return { bitRate, sampleRate, samples, length, side };
}

function firstFrame(bytes) {
  for (let at = 0; at + 4 <= bytes.length; at += 1) {
    const frame = mpegFrame(bytes, at);
    if (frame && (at + frame.length + 4 > bytes.length || mpegFrame(bytes, at + frame.length))) {
      return { at, ...frame };
    }
  }
  return null;
}

function countedFrames(bytes, frame) {
  const xing = frame.at + 4 + frame.side;
  if (["Xing", "Info"].includes(ascii(bytes, xing, 4)) && bytes[xing + 7] & 1) {
    return unsigned(bytes, xing + 8, 4);
  }
  return ascii(bytes, frame.at + 36, 4) === "VBRI" ? unsigned(bytes, frame.at + 50, 4) : null;
}

async function mpegSeconds(source, from, trailing) {
  const bytes = await source.bytes(from, TEXT_LIMIT);
  const frame = firstFrame(bytes);
  if (!frame) return null;
  const frames = countedFrames(bytes, frame);
  return frames === null
    ? ((source.size - from - frame.at - trailing) * 8) / frame.bitRate
    : (frames * frame.samples) / frame.sampleRate;
}

async function readMpeg(source, tag) {
  const last = await id3v1Of(source);
  return {
    ...tagsFrom({ ...last.fields, ...tag.fields }),
    seconds: await mpegSeconds(source, tag.end, last.length),
  };
}

const VORBIS_FIELDS = {
  TITLE: "title", ARTIST: "artist", ALBUM: "album", ALBUMARTIST: "albumArtist", TRACKNUMBER: "track", DISCNUMBER: "disc",
  ...OWN_FIELDS,
};

async function vorbisComments(source, from) {
  const fields = {};
  let at = from + 4 + little(await source.bytes(from, 4), 0, 4);
  const count = little(await source.bytes(at, 4), 0, 4);
  at += 4;
  for (let read = 0; read < count && at + 4 <= source.size; read += 1) {
    const length = little(await source.bytes(at, 4), 0, 4);
    const start = latin1(await source.bytes(at + 4, Math.min(length, 32)));
    const equals = start.indexOf("=");
    const name = VORBIS_FIELDS[start.slice(0, Math.max(equals, 0)).toUpperCase()];
    if (name !== undefined) {
      const value = await source.bytes(at + 5 + equals, Math.min(length - equals - 1, TEXT_LIMIT));
      add(fields, name, valuesOf(guessed(value)));
    }
    at += 4 + length;
  }
  return fields;
}

async function readFlac(source, from) {
  let fields = {};
  let seconds = null;
  let at = from + 4;
  let last = false;
  while (!last && at + 4 <= source.size) {
    const header = await source.bytes(at, 4);
    const type = header[0] & 127;
    const length = unsigned(header, 1, 3);
    last = header[0] > 127;
    if (type === 0) {
      const info = await source.bytes(at + 4, 18);
      const rate = unsigned(info, 10, 3) >> 4;
      const samples = (info[13] & 15) * 2 ** 32 + unsigned(info, 14, 4);
      seconds = rate > 0 ? samples / rate : null;
    }
    if (type === 4) {
      fields = await vorbisComments(source, at + 4);
    }
    at += 4 + length;
  }
  return { ...tagsFrom(fields), seconds };
}

const OGG_PAGES = 2000;

async function oggHeaders(source) {
  const packets = [[]];
  let serial = null;
  let at = 0;
  for (let pages = 0; pages < OGG_PAGES && packets.length < 3 && at + 27 <= source.size; pages += 1) {
    const header = await source.bytes(at, 27);
    if (ascii(header, 0, 4) !== "OggS") break;
    const lacing = await source.bytes(at + 27, header[26]);
    const own = little(header, 14, 4);
    serial = serial ?? own;
    let offset = at + 27 + header[26];
    for (const segment of lacing) {
      if (own === serial) {
        packets.at(-1).push({ offset, length: segment });
        if (segment < 255) packets.push([]);
      }
      offset += segment;
    }
    at = offset;
  }
  return { serial, identification: rangedSource(source, packets[0]), comments: rangedSource(source, packets[1] ?? []) };
}

async function lastGranule(source, serial) {
  const length = Math.min(source.size, TEXT_LIMIT * 2);
  const tail = await source.bytes(source.size - length, length);
  for (let at = tail.length - 27; at >= 0; at -= 1) {
    if (ascii(tail, at, 4) === "OggS" && little(tail, at + 14, 4) === serial) {
      return little(tail, at + 6, 8);
    }
  }
  return 0;
}

async function readOggFlac(source, serial, identification, comments) {
  const info = await identification.bytes(17, 18);
  const rate = unsigned(info, 10, 3) >> 4;
  return {
    ...tagsFrom(await vorbisComments(comments, 4)),
    seconds: rate > 0 ? (await lastGranule(source, serial)) / rate : null,
  };
}

async function readOgg(source) {
  const { serial, identification, comments } = await oggHeaders(source);
  const head = await identification.bytes(0, 16);
  const vorbis = ascii(head, 1, 6) === "vorbis";
  const opus = ascii(head, 0, 8) === "OpusHead";
  const flac = ascii(head, 1, 4) === "FLAC";
  if (flac) return readOggFlac(source, serial, identification, comments);
  if (!vorbis && !opus) return null;
  const rate = opus ? 48000 : little(head, 12, 4);
  const skipped = opus ? little(head, 10, 2) : 0;
  const samples = (await lastGranule(source, serial)) - skipped;
  return {
    ...tagsFrom(await vorbisComments(comments, opus ? 8 : 7)),
    seconds: rate > 0 ? samples / rate : null,
  };
}

async function boxesIn(source, from, end) {
  const boxes = [];
  let at = from;
  while (at + 8 <= end) {
    const header = await source.bytes(at, 16);
    const short = unsigned(header, 0, 4);
    const size = short === 1 ? unsigned(header, 8, 8) : short === 0 ? end - at : short;
    const body = short === 1 ? 16 : 8;
    if (size < body) break;
    boxes.push({ type: ascii(header, 4, 4), start: at + body, end: Math.min(at + size, end) });
    at += size;
  }
  return boxes;
}

async function childOf(source, box, type) {
  return box === undefined ? undefined : (await boxesIn(source, box.start, box.end)).find((child) => child.type === type);
}

async function movieSeconds(source, box) {
  if (box === undefined) return null;
  const bytes = await source.bytes(box.start, 32);
  const long = bytes[0] === 1;
  const scale = unsigned(bytes, long ? 20 : 12, 4);
  return scale > 0 ? unsigned(bytes, long ? 24 : 16, long ? 8 : 4) / scale : null;
}

async function itemsOf(source, meta) {
  if (meta === undefined) return [];
  const quickTime = ascii(await source.bytes(meta.start + 4, 4), 0, 4) === "hdlr";
  const list = await childOf(source, { start: meta.start + (quickTime ? 0 : 4), end: meta.end }, "ilst");
  return list === undefined ? [] : boxesIn(source, list.start, list.end);
}

const MP4_TEXTS = { "\xa9nam": "title", "\xa9ART": "artist", "\xa9alb": "album", aART: "albumArtist" };
const MP4_NUMBERS = { trkn: "track", disk: "disc" };

async function ownItem(source, item, fields) {
  const children = await boxesIn(source, item.start, item.end);
  const named = children.find((child) => child.type === "name");
  const value = children.find((child) => child.type === "data");
  if (named === undefined || value === undefined) return;
  const name = OWN_FIELDS[latin1(await source.bytes(named.start + 4, Math.min(named.end - named.start - 4, TEXT_LIMIT)))];
  if (name === undefined) return;
  add(fields, name, valuesOf(guessed(await source.bytes(value.start + 8, Math.min(value.end - value.start - 8, TEXT_LIMIT)))));
}

async function readMp4(source) {
  const movie = (await boxesIn(source, 0, source.size)).find((box) => box.type === "moov");
  const meta = await childOf(source, await childOf(source, movie, "udta"), "meta");
  const fields = {};
  for (const item of await itemsOf(source, meta)) {
    const name = MP4_TEXTS[item.type];
    const number = MP4_NUMBERS[item.type];
    if (item.type === "----") await ownItem(source, item, fields);
    if (name === undefined && number === undefined) continue;
    for (const data of (await boxesIn(source, item.start, item.end)).filter((child) => child.type === "data")) {
      const value = await source.bytes(data.start + 8, Math.min(data.end - data.start - 8, TEXT_LIMIT));
      add(fields, name ?? number, name === undefined ? [String(unsigned(value, 2, 2))] : valuesOf(guessed(value)));
    }
  }
  return { ...tagsFrom(fields), seconds: await movieSeconds(source, await childOf(source, movie, "mvhd")) };
}

async function readWav(source) {
  let tag = {};
  let rate = 0;
  let length = 0;
  let at = 12;
  while (at + 8 <= source.size) {
    const header = await source.bytes(at, 8);
    const id = ascii(header, 0, 4);
    const size = little(header, 4, 4);
    if (id === "fmt ") rate = little(await source.bytes(at + 16, 4), 0, 4);
    if (id === "data") length = Math.min(size, source.size - at - 8);
    if (id === "id3 " || id === "ID3 ") tag = (await id3Of(rangedSource(source, [{ offset: at + 8, length: size }]))).fields;
    at += 8 + size + (size % 2);
  }
  return { ...tagsFrom(tag), seconds: rate > 0 ? length / rate : null };
}

const ADTS_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

function isAdts(bytes) {
  return bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0;
}

async function adtsSeconds(source, from) {
  const bytes = await source.bytes(from, TEXT_LIMIT);
  const rate = ADTS_RATES[(bytes[2] >> 2) & 15];
  let at = 0;
  let frames = 0;
  while (at + 7 <= bytes.length && isAdts(bytes.subarray(at, at + 2))) {
    const length = ((bytes[at + 3] & 3) << 11) | (bytes[at + 4] << 3) | (bytes[at + 5] >> 5);
    if (length < 7) break;
    at += length;
    frames += 1;
  }
  return rate && frames > 0 ? (((source.size - from) * frames) / at) * (1024 / rate) : null;
}

async function readAiff(source) {
  let tag = {};
  let seconds = null;
  let at = 12;
  while (at + 8 <= source.size) {
    const header = await source.bytes(at, 8);
    const id = ascii(header, 0, 4);
    const size = unsigned(header, 4, 4);
    if (id === "COMM") {
      const common = await source.bytes(at + 8, 18);
      const rate = unsigned(common, 10, 4) * 2 ** (unsigned(common, 8, 2) - 16383 - 31);
      seconds = rate > 0 ? unsigned(common, 2, 4) / rate : null;
    }
    if (id === "ID3 ") tag = (await id3Of(rangedSource(source, [{ offset: at + 8, length: size }]))).fields;
    at += 8 + size + (size % 2);
  }
  return { ...tagsFrom(tag), seconds };
}

async function readAudio(source, path) {
  const head = await source.bytes(0, 12);
  if (ascii(head, 0, 4) === "OggS") return readOgg(source);
  if (ascii(head, 4, 4) === "ftyp") return readMp4(source);
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WAVE") return readWav(source);
  if (ascii(head, 0, 4) === "FORM" && ascii(head, 8, 3) === "AIF") return readAiff(source);
  const tag = await id3Of(source);
  const start = await source.bytes(tag.end, 4);
  if (ascii(start, 0, 4) === "fLaC") return readFlac(source, tag.end);
  if (isAdts(start)) return { ...tagsFrom(tag.fields), seconds: await adtsSeconds(source, tag.end) };
  return tag.end > 0 || /\.mp3$/i.test(path) || mpegFrame(head, 0) ? readMpeg(source, tag) : null;
}

const INDEX = "index";
const INDEX_VERSION = 5;
const CHUNK = 500;
const READING_MS = 20000;
const FILES_PER_STRETCH = 100;
const IMPORT_PAGE = 1000;

function unique(names) {
  return [...new Set(names)];
}

function described(tags, named) {
  const tagged = (tags?.artists ?? []).flatMap(creditsOf);
  if (tags?.title == null) {
    return { title: named.title, credits: tagged.length > 0 ? tagged : named.credits };
  }
  if (tagged.length > 0) {
    const titled = titledFrom(withoutNoiseGroups(tags.title));
    return { title: titled.title, credits: unique([...tagged, ...titled.guests]) };
  }
  const own = namedBy(tags.title);
  return { title: own.title, credits: own.credits.length > 0 ? own.credits : named.credits };
}

function linked(name, links = []) {
  return links.length > 0 ? { [name]: links } : {};
}

function songOf(file, tags) {
  const named = fileNamed(file.path);
  const found = described(tags, named);
  const credits = found.credits;
  const title = credits.length > 0 ? found.title : (tags?.title ?? bareName(file.path));
  const seconds = Math.round(tags?.seconds ?? 0);
  return {
    title,
    key: titleKey(title),
    names: unique(withListed(credits).map(wordsOf)),
    credits,
    album: tags?.album ?? null,
    albumArtists: tags?.albumArtists ?? [],
    identity: JSON.stringify([titleKey(title), credits.map(wordsOf), wordsOf(tags?.album ?? "")]),
    position: tags?.position ?? named.track,
    disc: tags?.disc ?? null,
    durationSec: seconds > 0 ? seconds : null,
    ...linked("links", tags?.links),
    ...linked("albumLinks", tags?.albumLinks),
  };
}

async function entryOf(file) {
  let failed = false;
  const source = fileSource(file);
  const watched = {
    size: source.size,
    bytes: (offset, length) =>
      source.bytes(offset, length).catch((error) => {
        failed = true;
        throw error;
      }),
  };
  const tags = await readAudio(watched, file.path).catch(() => null);
  return failed ? null : { folder: file.folder, path: file.path, size: file.size, modifiedAt: file.modifiedAt, song: songOf(file, tags) };
}

async function listed() {
  const files = [];
  let cursor = null;
  while (true) {
    const page = await host.files.list(cursor === null ? {} : { cursor });
    files.push(...page.files);
    cursor = page.next;
    if (cursor === null) return { files: files.filter(isAudio), away: page.unavailable };
  }
}

function chunkKey(at) {
  return `${INDEX}:${at}`;
}

function nextStretch() {
  return host.storage.get({ key: INDEX });
}

async function storedIndex() {
  const text = await host.storage.get({ key: INDEX });
  const header = text === null ? null : JSON.parse(text);
  if (header?.version !== INDEX_VERSION) {
    return { text, chunks: [], away: [], entries: [] };
  }
  const chunks = [];
  const entries = [];
  for (let at = 0; at < header.chunks; at += 1) {
    chunks.push(await host.storage.get({ key: chunkKey(at) }));
    entries.push(...JSON.parse(chunks[at]));
  }
  return { text, chunks, away: header.away, entries };
}

async function keep(stored, entries, away) {
  const count = Math.ceil(entries.length / CHUNK);
  for (let at = 0; at < Math.max(count, stored.chunks.length); at += 1) {
    const value = at < count ? JSON.stringify(entries.slice(at * CHUNK, (at + 1) * CHUNK)) : null;
    await (value === (stored.chunks[at] ?? null) ? nextStretch() : host.storage.set({ key: chunkKey(at), value }));
  }
  const header = JSON.stringify({ version: INDEX_VERSION, chunks: count, away });
  if (header !== stored.text) {
    await host.storage.set({ key: INDEX, value: header });
  }
}

function placeOf(file) {
  return `${file.folder}\0${file.path}`;
}

function byPlace(one, other) {
  const first = placeOf(one);
  const second = placeOf(other);
  return first < second ? -1 : Number(first > second);
}

function compared(stored, files, away) {
  const known = new Map(stored.entries.map((entry) => [placeOf(entry), entry]));
  const kept = stored.entries.filter((entry) => away.includes(entry.folder));
  const unread = [];
  for (const file of files) {
    const entry = known.get(placeOf(file));
    if (entry?.size === file.size && entry.modifiedAt === file.modifiedAt) {
      kept.push(entry);
      continue;
    }
    unread.push(file);
  }
  return { kept, unread };
}

async function readInTime(files) {
  const deadline = Date.now() + READING_MS;
  const entries = [];
  let tried = 0;
  while (tried < files.length && (tried === 0 || Date.now() < deadline)) {
    const entry = await entryOf(files[tried]);
    if (entry !== null) entries.push(entry);
    tried += 1;
    if (tried % FILES_PER_STRETCH === 0) await nextStretch();
  }
  return { entries, tried };
}

async function refreshedIndex() {
  const stored = await storedIndex();
  const { files, away } = await listed();
  await nextStretch();
  const { kept, unread } = compared(stored, files, away);
  const { entries: fresh, tried } = await readInTime(unread);
  const pending = unread.length - tried;
  const same = tried === 0 && kept.length === stored.entries.length && JSON.stringify(away) === JSON.stringify(stored.away);
  if (same) return { entries: stored.entries, away, pending };
  await nextStretch();
  const entries = [...kept, ...fresh].sort(byPlace);
  await nextStretch();
  await keep(stored, entries, away);
  return { entries, away, pending };
}

function present({ entries, away }) {
  return entries.filter((entry) => !away.includes(entry.folder));
}

function byTitle(entries) {
  const titles = new Map();
  for (const entry of entries) {
    const same = titles.get(entry.song.key) ?? [];
    same.push(entry);
    titles.set(entry.song.key, same);
  }
  return titles;
}

function isBy(found, song) {
  if (song.artists.length === 0) return found.credits.length === 0 && found.title === song.title;
  const artists = song.artists.map(wordsOf);
  return found.names.some((name) => artists.some((wanted) => sameCredit(name, wanted)));
}

function filesOf(titles, song) {
  return (titles.get(titleKey(song.title)) ?? [])
    .filter((entry) => isBy(entry.song, song))
    .map(({ folder, path, song: { durationSec } }) => (durationSec === null ? { folder, path } : { folder, path, durationSec }));
}

async function locate({ songs }) {
  const index = await refreshedIndex();
  await nextStretch();
  const titles = byTitle(present(index));
  await nextStretch();
  return {
    items: songs.map((song) => ({ ref: song.ref, files: filesOf(titles, song) })).filter((item) => item.files.length > 0),
    next: null,
    pending: index.pending,
  };
}

function credit(name) {
  return { name, url: null };
}

function albumOf(song) {
  const signed = song.credits.length > 0 || song.albumArtists.length > 0;
  return song.album === null || !signed ? null : { title: song.album, artists: song.albumArtists.map(credit), ...linked("links", song.albumLinks) };
}

function importedSong({ folder, path, song }) {
  return {
    kind: "song",
    title: song.title,
    artists: song.credits.map(credit),
    album: albumOf(song),
    position: song.position,
    disc: song.disc,
    durationSec: song.durationSec,
    likedAt: null,
    file: { folder, path },
    ...linked("links", song.links),
  };
}

function offeredAs(entry) {
  if (entry.song.credits.length === 0) return placeOf(entry);
  return entry.song.key === "" ? null : entry.song.identity;
}

function importable(entries) {
  const songs = new Map();
  for (const entry of entries) {
    const offered = offeredAs(entry);
    if (offered !== null && !songs.has(offered)) songs.set(offered, entry);
  }
  return [...songs.values()];
}

function pageFrom(index, start) {
  const songs = importable(present(index));
  const end = start + IMPORT_PAGE;
  return { items: songs.slice(start, end).map(importedSong), next: end < songs.length ? `item:${end}` : null };
}

async function importSongs({ kind, cursor }) {
  if (kind !== "song") host.fail("unsupported", kind);
  const page = /^item:(\d+)$/.exec(cursor ?? "");
  if (page) return pageFrom(await storedIndex(), Number(page[1]));
  const index = await refreshedIndex();
  if (index.pending > 0) return { items: [], next: `read:${index.pending}` };
  await nextStretch();
  return pageFrom(index, 0);
}

export default { locate, import: importSongs };
