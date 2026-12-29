# Bera IDE Lyrics
Own lyric-video generator powered by Bera API music + lyrics (no Gifted backend/key).
Styles: ide, code, spotify, karaoke, imessage, whatsapp, terminal, retro, neon, vinyl, album, wave, quote.
Run: `node server.js` (needs ffmpeg + python3/Pillow). Env: PORT, BERA_API_BASE, BERA_API_KEY (optional), IDE_API_KEY.
API: GET /v1/idelyrics/search?q=... (many playable results with title/artist/duration/thumbnail), POST /v1/idelyrics (pass `selected:{id,title,artist}` to generate from that exact track without re-searching; direct title-only generate still works), GET /v1/idelyrics/jobs/:id, /preview, /download, GET /health.
Jobs run one at a time. Rendering reports frame progress (70–95%) and cannot hang forever: idle renders are killed after RENDER_IDLE_MS (default 60000), absolute cap RENDER_TIMEOUT_MS. RENDER_FPS defaults to 15 for phone/Termux speed. Audio downloads follow redirects manually without forwarding the API key cross-host, validate MP3/audio bytes, retry guest access and the next search results, and surface upstream status/snippets on failure. Preview/download also accept ?key= for <video> Range streaming.
