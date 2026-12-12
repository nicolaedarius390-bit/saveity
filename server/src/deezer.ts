import { normalizeIsrc } from "./catalog.js";
import { extractFeatFromTitle, extractVersion, fold } from "./normalize.js";
import type { Track } from "./types.js";

// Catalogul labelului din API-ul public Deezer (fără chei). Albumul are `label`, piesa are `isrc` și rolurile artiștilor.
// Spotify a blocat aplicațiile noi pentru ~24 h după câteva sute de cereri; Deezer cere doar max. 50 de cereri la 5 s.
// Deezer nu dă autorii (`writers`): aceia vin din CSV.

const API = "https://api.deezer.com";
const GAP_MS = 120; // ~8 cereri/s, sub limita de 10/s

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let last = 0;
async function get<T>(path: string, tries = 4): Promise<T> {
  const wait = last + GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`);
  if (!res.ok) throw new Error(`Deezer ${path}: HTTP ${res.status}`);
  const json = (await res.json()) as T & { error?: { code?: number; message?: string } };
  if (json.error) {
    // cod 4 = „Quota limit exceeded”: așteptăm fereastra de 5 s și reîncercăm
    if (json.error.code === 4 && tries > 0) {
      await sleep(5500);
      return get(path, tries - 1);
    }
    throw new Error(`Deezer ${path}: ${json.error.message ?? "eroare"}`);
  }
  return json;
}

interface DArtist { id: number; name: string; nb_fan?: number; role?: string }
interface DAlbum { id: number; title: string; label?: string; release_date?: string; tracks?: { data: { id: number }[] } }
export interface DTrack {
  id: number;
  title: string;
  title_short?: string;
  title_version?: string;
  isrc?: string;
  duration?: number;
  contributors?: DArtist[];
  artist?: DArtist;
}

/** Piesa Deezer → piesa din catalog. Versiunea și feat. scrise în titlu se separă ca la rândurile din liste. */
export function toTrack(t: DTrack, album: DAlbum): Track | null {
  const isrc = normalizeIsrc(t.isrc);
  if (!/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc)) return null;
  const raw = [t.title_short ?? t.title, t.title_version].filter(Boolean).join(" ");
  const noFeat = extractFeatFromTitle(raw);
  const { title, version } = extractVersion(noFeat.title);
  const contributors = t.contributors?.length ? t.contributors : t.artist ? [{ ...t.artist, role: "Main" }] : [];
  const main = contributors.filter((c) => c.role !== "Featured").map((c) => c.name);
  const feat = contributors.filter((c) => c.role === "Featured").map((c) => c.name);
  const artists = main.length ? main : [t.artist?.name ?? "?"];
  return {
    id: `t_${isrc}`,
    isrc,
    title,
    version,
    artists,
    featured: [...new Set([...feat, ...noFeat.featured])].filter((f) => !artists.some((a) => fold(a) === fold(f))),
    durationSec: t.duration,
    album: album.title,
    label: album.label,
    releaseYear: album.release_date ? Number(album.release_date.slice(0, 4)) || undefined : undefined,
    producerShare: 100,
    source: "deezer",
  };
}

/** Artistul cu numele exact (pliat) și cei mai mulți fani: „Inna” are mai multe pagini, vrem cântăreața. */
async function findArtist(name: string): Promise<DArtist | undefined> {
  const res = await get<{ data: DArtist[] }>(`/search/artist?q=${encodeURIComponent(name)}&limit=10`);
  return res.data
    .filter((a) => fold(a.name) === fold(name))
    .sort((a, b) => (b.nb_fan ?? 0) - (a.nb_fan ?? 0))[0];
}

export async function fetchDeezerCatalog(
  artistNames: string[],
  labelFilter: string | undefined,
  log: (m: string) => void = console.log,
): Promise<Track[]> {
  const tracks = new Map<string, Track>();
  const seenAlbums = new Set<number>();
  const seenTracks = new Set<number>();
  for (const name of artistNames) {
    const artist = await findArtist(name);
    if (!artist) {
      log(`Deezer: n-am găsit artistul „${name}”`);
      continue;
    }
    const albumIds: number[] = [];
    let next: string | undefined = `/artist/${artist.id}/albums?limit=100`;
    while (next) {
      const page: { data: { id: number }[]; next?: string } = await get(next);
      albumIds.push(...page.data.map((a) => a.id));
      next = page.next;
    }
    let kept = 0;
    let added = 0;
    for (const id of albumIds) {
      if (seenAlbums.has(id)) continue;
      seenAlbums.add(id);
      const album = await get<DAlbum>(`/album/${id}`);
      if (labelFilter && !fold(album.label ?? "").includes(fold(labelFilter))) continue;
      kept++;
      for (const { id: tid } of album.tracks?.data ?? []) {
        if (seenTracks.has(tid)) continue;
        seenTracks.add(tid);
        const t = toTrack(await get<DTrack>(`/track/${tid}`), album);
        if (t && !tracks.has(t.isrc)) {
          tracks.set(t.isrc, t);
          added++;
        }
      }
    }
    log(`Deezer: ${artist.name}: ${albumIds.length} albume, ${kept} cu labelul cerut, ${added} piese noi (total ${tracks.size})`);
  }
  return [...tracks.values()];
}
