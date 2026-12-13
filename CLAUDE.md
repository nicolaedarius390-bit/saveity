# Royalty Radar

Hackathon HackStage 2026. Citește `PLAN.md` la începutul fiecărei sesiuni.

- Monorepo npm: `server/` (Node + TS + Hono) și `web/` (React + Vite + Tailwind).
- Pornire: `npm install`, apoi `npm run dev` (server pe 3001, web pe 5173, proxy `/api` → 3001).
- Teste: `npm test` (node:test prin tsx).
- Contractul de date e în `server/src/types.ts`. Web-ul îl importă de acolo; nu dubla tipurile.
- Starea aplicației e un fișier JSON (`data/state.json`, ignorat de git). `npm run reset` o reface din `data/`.
- Răspunsurile Claude se salvează în `data/cache/ai/` după hash. Cu `AI_OFFLINE=1` serverul citește doar din cache.
- AI prin Claude Code, nu prin API: `server/src/ai.ts` pornește `claude -p --json-schema` pe abonamentul contului logat (fără `ANTHROPIC_API_KEY`, fără SDK).
- Model: `claude-opus-5-5`. Răspunsuri JSON validate cu zod. Cifrele din cereri le pune codul, nu AI-ul.
- Listele reale au mii de rânduri: nu trimite liste întregi la Claude. PDF-urile cu text se citesc din coordonate (`extract/pdfTable.ts`).
- Cererile către UCMR-ADA, UPFR, CREDIDAM: template-uri Mustache în `data/templates/` (câmpurile în `campuri.json`), tipărite în PDF cu Chromium (`CHROME_PATH` sau cel din `~/.cache/ms-playwright`). UCMR-ADA: documentele oficiale 1–4; Declarația operei (2) e formularul oficial 2025 (`ucmr-ada-2-declaratia-operei-2025.pdf`), completat prin text la coordonate în `server/src/ucmrDeclaratie.ts`, fără Chromium. UPFR (pct. 3.2.9 a–e) și CREDIDAM (Procedura, pct. 0–5): documentele „doar când e cazul” le alege `templatesFor` (`requests.ts`). Profilul titularului e în `data/profile.json` (ignorat de git); CNP, IBAN, domiciliu nu se salvează.
- Date fictive: câmpul `simulated: true` și eticheta `SIMULAT` în UI.
- Nu trimite la Claude date personale (CNP, IBAN, adrese). Cheile doar în `.env`.
- Crawler: doar domeniile din `data/sources.json`, respectă robots.txt, fără login-uri.
- Textele din UI sunt în română.
- Skill `watch` (`.claude/skills/watch/`, din github.com/bradautomates/claude-video, MIT): `/watch <URL sau fișier>` scoate cadre și transcriere dintr-un video. Are nevoie de `ffmpeg` și `yt-dlp`. Cu motorul `gemini` video-ul pleacă la Google: pentru materiale private folosește `--engine local`.
