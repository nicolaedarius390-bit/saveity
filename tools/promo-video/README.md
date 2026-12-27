# Video-ul promo (dec 2026)

Video-ul e filmat din aplicația reală, într-un Chrome fără fereastră condus prin CDP, peste o **copie de test** (bază de date separată,
`DEMO_MODE=1`). Pe ecran, numele artiștilor reali din catalogul demo sunt înlocuite cu nume inventate și apare eticheta „DATE
DEMONSTRATIVE”. Coloana sonoră e generată din cod (sinteză), fără eșantioane.

| Fișier | Ce face |
|---|---|
| `common.mjs` | Contul, numele inventate, Chrome prin CDP, captura cadrelor, codarea MP4 (30 fps). Zoom-ul se face doar pe `main#continut`: transform pe `#root` întinde fundalurile fixe (pânzele). |
| `spider-engine.js` | Păianjenul din `web/src/components/Crawler.tsx`, portat în JS simplu, plus `scale`, `thread` (fir) și `carry` (ceva agățat). |
| `overlay.js` | Intro-ul (raza de lumină, sigla, subtitlul), întrebarea, subtitrările și eticheta. |
| `final.mjs` | Video-ul principal: intro → crawler → saltul păianjenului → rezultate → leagănul → potriviri → confirmare → dizolvare → artist → finalul cu sigla neon. |
| `weave.mjs` | Țesutul siglei din crawler (apare doar la prima scanare după resetare), lipit înainte de final. |
| `audio.mjs` (+ `intro.mjs`, `styles.mjs`) | Coloana sonoră: clape rare la început (`clape`), mijloc cinematic cu clape (`cinema`), efectele pe momentele din video. |
| `demos.mjs`, `demos2.mjs` | Probele cu păianjenul din care s-au ales variantele (istoric). |

## Cum se reface

1. O copie de test, separată de datele tale (din `server/` și `web/`, în terminale diferite):
   ```
   PORT=3011 DB_FILE=<folder temporar>/promo-app.db DEMO_MODE=1 AI_OFFLINE=1 CRAWL_DAILY=0 SMTP_HOST= npx tsx src/index.ts
   PORT=3011 DB_FILE=<același fișier> DEMO_MODE=1 AI_OFFLINE=1 CRAWL_DAILY=0 SMTP_HOST= npx tsx src/worker.ts
   API_URL=http://localhost:3011 npx vite --port 5180 --strictPort
   ```
   Pe http://localhost:5180 îți faci un cont de test (emailul se confirmă din `data/outbox/`).
2. Variabile: `PROMO_EMAIL`, `PROMO_PASS` (contul de test), `FFMPEG` (calea către ffmpeg, de ex. din `ffmpeg-static`),
   opțional `CHROME_PATH` și `PROMO_URL` (implicit `http://localhost:5180`).
3. Filmarea (`<out>` e un folder de lucru):
   ```
   node final.mjs <out> <out>/main.mp4
   node weave.mjs <out>/weave <out>/weave/weave.mp4     # repetă dacă țesutul e întrerupt (scanare prea rapidă)
   ```
4. Lipirea țesutului înainte de final (tăieturile de acum: 51,0 s și 51,45 s în `main.mp4`):
   ```
   ffmpeg -i main.mp4 -i weave/weave.mp4 -filter_complex "[0:v]trim=0:51.0,setpts=PTS-STARTPTS[a];[1:v]trim=0:6.25,setpts=PTS-STARTPTS[w];[0:v]trim=start=51.45,setpts=PTS-STARTPTS[b];[a][w]xfade=transition=fade:duration=0.5:offset=50.5[aw];[aw][b]xfade=transition=fade:duration=0.6:offset=56.15,format=yuv420p[v]" -map "[v]" -c:v libx264 -preset slow -crf 17 -movflags +faststart Saveity-promo.mp4
   ```
5. Sunetul și montajul final:
   ```
   node audio.mjs sound.wav            # implicit: mijloc „cinema”, început „clape”
   ffmpeg -i sound.wav -af "loudnorm=I=-14:TP=-1.2:LRA=11" -ar 48000 sound-norm.wav
   ffmpeg -i Saveity-promo.mp4 -i sound-norm.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart Saveity-promo-sunet.mp4
   ```

Momentele din sunet sunt legate de cele din video (drop-ul pe impactul păianjenului la 18,57 s, neonul la 58,75 s). Dacă schimbi
timpii din `final.mjs`, mută și efectele din `audio.mjs`.
