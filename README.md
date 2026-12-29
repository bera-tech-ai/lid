# Bera IDE Lyrics
Own lyric-video generator powered by Bera API music + lyrics (no Gifted backend/key).
Styles: ide, code, spotify, karaoke, imessage, whatsapp, terminal, retro, neon, vinyl, album, wave, quote.
Run: `node server.js` (needs ffmpeg + python3/Pillow). Env: PORT, BERA_API_BASE, BERA_API_KEY (optional), IDE_API_KEY.
API: POST /v1/idelyrics, GET /v1/idelyrics/jobs/:id, /preview, /download, GET /health.
