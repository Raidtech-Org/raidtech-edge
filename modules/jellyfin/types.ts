// What the PC side of EdgeFin tells the Edge. No token, no server secret: the Edge only gets this.

export const JF_ID = "jellyfin";

/** Where the link with the server stands. */
export type JfSetup =
  /** No server chosen yet. */
  | "server"
  /** A server, no account: Quick Connect's code is shown (`quick`). */
  | "link"
  | "ok";

export interface JfServer {
  name: string;
  url: string;
  version?: string;
}

/** An audio or subtitle track of what is playing. */
export interface JfTrack {
  index: number;
  label: string;
}

export interface JfChapter {
  title: string;
  /** ms from the start. */
  at: number;
}

export type JfSegmentKind = "intro" | "outro" | "recap" | "preview" | "commercial";

/** A part one may skip (the opening, the credits…), in ms. */
export interface JfSegment {
  kind: JfSegmentKind;
  start: number;
  end: number;
}

export type JfKind = "movie" | "series" | "season" | "episode" | "album" | "artist" | "song" | "video" | "folder" | "channel" | "other";

/** What a player is playing. */
export interface JfNow {
  id: string;
  kind: JfKind;
  title: string;
  /** "The Long Night · S2 E4", the artist, the year. */
  subtitle?: string;
  /** Portrait or square picture (a path on the hub). */
  poster?: string;
  /** The poster is square (music). */
  square?: boolean;
  backdrop?: string;
  /** ms; 0 when unknown (live TV). */
  duration: number;
  /** ms, true at `at` (the PC's clock): add the time since then while playing. */
  position: number;
  at: number;
  paused: boolean;
  muted: boolean;
  /** 0–100, when the player says. */
  volume?: number;
  canSeek: boolean;
  audio: JfTrack[];
  subs: JfTrack[];
  audioIndex?: number;
  /** -1 or undefined: no subtitles. */
  subIndex?: number;
  chapters: JfChapter[];
  segments: JfSegment[];
  /** The server converts the video for this player. */
  transcoding?: boolean;
  /** Items in the player's queue. */
  queue: number;
}

/** A Jellyfin app that can be driven from here. */
export interface JfPlayer {
  /** Its session's id. */
  id: string;
  /** Stays the same when the app restarts: what we remember. */
  deviceId: string;
  /** "Living room TV". */
  device: string;
  /** "Jellyfin Web", "Jellyfin MPV Shim". */
  client: string;
  user?: string;
  /** General commands it takes (Jellyfin's names). */
  commands: string[];
  now?: JfNow;
}

/** The Xeneon itself as a player, among the others' deviceIds. */
export const HERE = "here";

/** What the page can decode besides H.264, VP9, AAC, MP3, Opus and FLAC. */
export interface JfCan {
  mkv: boolean;
  hevc: boolean;
  av1: boolean;
  ac3: boolean;
  eac3: boolean;
}

/** What plays on the Xeneon. */
export interface JfHere {
  /** The page that plays it (several can be connected). */
  client: string;
  /** Changes with the stream: another item, another sound track. */
  key: string;
  /** Paths on the hub. */
  url: string;
  /** Text subtitles to show over the picture. */
  subs?: string;
  hls: boolean;
  video: boolean;
  /** First, last of the queue. */
  first: boolean;
  last: boolean;
  now: JfNow;
}

export interface JfSettings {
  /** The Edge Island while something plays. */
  island: boolean;
  /** The island and Now playing offer to skip the opening, the recap and the credits. */
  skip: boolean;
}

export interface JfState {
  setup: JfSetup;
  server?: JfServer;
  user?: string;
  /** Quick Connect: the code to type in a Jellyfin app already signed in. */
  quick?: { code: string };
  /** Servers that answered on the local network. */
  found: JfServer[];
  /** What is wrong now, ready to show. */
  error?: string;
  players: JfPlayer[];
  here?: JfHere;
  /** The player the Edge drives and plays on (its deviceId, or HERE). */
  target?: string;
  settings: JfSettings;
}

/** A film, a series, an episode… as a card. */
export interface JfItem {
  id: string;
  kind: JfKind;
  title: string;
  subtitle?: string;
  poster?: string;
  square?: boolean;
  /** 16:9 picture. */
  thumb?: string;
  /** 0–1 watched so far (0: not started). */
  progress: number;
  played: boolean;
  favorite: boolean;
  /** Episodes not watched yet (a series, a season). */
  unplayed?: number;
}

export interface JfLibrary {
  id: string;
  name: string;
  /** Jellyfin's collection type ("movies", "tvshows", "music"…). */
  type: string;
}

export interface JfHome {
  resume: JfItem[];
  nextUp: JfItem[];
  latest: { library: JfLibrary; items: JfItem[] }[];
  libraries: JfLibrary[];
}

export interface JfPage {
  items: JfItem[];
  total: number;
  start: number;
}

export interface JfDetail extends JfItem {
  overview?: string;
  /** "2021", "2 h 14", "PG-13", "★ 7.8": ready to join. */
  facts: string[];
  genres: string[];
  backdrop?: string;
  /** ms where it was left (0: from the start). */
  resumeAt: number;
  /** ms. */
  duration: number;
  /** A series' seasons. */
  seasons?: JfItem[];
  /** The season shown among them. */
  season?: string;
  /** What it holds: a season's episodes, an album's songs, a collection's films. */
  children?: JfItem[];
  /** A series: the episode Play starts. */
  next?: JfItem;
}

export type JfSort = "name" | "added" | "year" | "rating";
export type JfPlayMode = "resume" | "start" | "next" | "last" | "shuffle";
