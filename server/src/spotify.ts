import { extractFeatFromTitle, extractVersion } from "./normalize.js";
import type { Track } from "./types.js";

// Catalogul labelului din Spotify, cu Client Credentials (fără login de utilizator).
// Netestat: verifică la primul apel că albumele au câmpul `label` completat.

const API = "https://api.spotify.com/v1";

async function token(): Promise<string> {
  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Lipsesc SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET în .env");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`Spotify token: HTTP ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function get<T>(t: string, url: string): Promise<T> {
  const res = await fetch(url.startsWith("http") ? url : `${API}${url}`, { headers: { authorization: `Bearer ${t}` } });
  if (res.status === 429) {
    const wait = Number(res.headers.get("retry-after") ?? 2);
    // Aplicațiile Spotify în modul de dezvoltare primesc uneori blocaj de ~24 h: nu așteptăm, spunem cât durează.
    if (wait > 60) throw new Error(`Spotify a limitat aplicația pentru ${Math.ceil(wait / 3600)} h (prea multe cereri); încearcă mai târziu sau cu alte chei`);
    await new Promise((r) => setTimeout(r, wait * 1000));
    return get(t, url);
  }
  if (!res.ok) throw new Error(`Spotify ${url}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

interface SArtist { id: string; name: string }
interface SAlbum { id: string; name: string; label?: string; release_date?: string }
interface STrack { id: string; name: string; artists: SArtist[]; duration_ms: number; external_ids?: { isrc?: string }; album?: SAlbum }

export async function fetchCatalog(artistIds: string[], labelFilter?: string): Promise<Track[]> {
  const t = await token();
  const tracks = new Map<string, Track>();
  for (const artistId of artistIds) {
    let next: string | null = `/artists/${artistId}/albums?include_groups=album,single,appears_on&limit=10`; // aplicațiile noi: max. 10 („Invalid limit” peste)
    const albumIds: string[] = [];
    while (next) {
      const page: { items: SAlbum[]; next: string | null } = await get(t, next);
      albumIds.push(...page.items.map((a) => a.id));
      next = page.next;
    }
    for (let i = 0; i < albumIds.length; i += 10) {
      const { albums } = await get<{ albums: (SAlbum & { tracks: { items: { id: string }[] } })[] }>(t, `/albums?ids=${albumIds.slice(i, i + 10).join(",")}`);
      for (const album of albums) {
        if (labelFilter && album.label && !album.label.toLowerCase().includes(labelFilter.toLowerCase())) continue;
        const ids = album.tracks.items.map((x) => x.id);
        for (let j = 0; j < ids.length; j += 50) {
          const { tracks: full } = await get<{ tracks: STrack[] }>(t, `/tracks?ids=${ids.slice(j, j + 50).join(",")}`);
          for (const s of full) {
            const isrc = s.external_ids?.isrc;
            if (!isrc || tracks.has(isrc)) continue;
            const [main, ...feat] = s.artists.map((a) => a.name);
            // Spotify scrie versiunea în titlu („Te Vas - Remix”, „Up (feat. X)”): o separăm ca la rândurile din liste.
            const noFeat = extractFeatFromTitle(s.name);
            const { title, version } = extractVersion(noFeat.title);
            tracks.set(isrc, {
              id: `t_${isrc}`,
              isrc,
              title,
              version,
              artists: [main],
              featured: [...new Set([...feat, ...noFeat.featured])],
              durationSec: Math.round(s.duration_ms / 1000),
              album: album.name,
              label: album.label,
              releaseYear: album.release_date ? Number(album.release_date.slice(0, 4)) : undefined,
              producerShare: 100,
              source: "spotify",
            });
          }
        }
      }
    }
  }
  return [...tracks.values()];
}
