# Call Assistant

An AI voice assistant that places phone calls on your behalf, has a real
back-and-forth conversation in Hinglish to deliver your message, and reports
back what happened — right in your terminal and on a simple mobile web page.

## How it works

1. Open the mobile web page (or POST to the API directly) and enter a
   contact name + message: `mummy` / `"I am coming in 5 minutes"`
2. The server places a call via Twilio
3. When the call connects, an AI (Gemini by default, Claude or a free
   scripted mode also supported) greets the person in Hinglish, delivers
   your message, and has a natural conversation — asking/answering
   follow-ups, not just reading a script
4. If asked something it can't know (like looking up a person, place, or
   business), it says so politely instead of hanging up
5. After the call ends, a summary + full transcript print in your terminal
   and appear automatically on the web page

## Project structure

```
call-assistant/
  package.json
  .env                  # your secrets — never commit this
  .env.example          # template showing what's needed
  .gitignore
  src/
    server.js           # Express server, Twilio call flow, routes
    claude.js            # Anthropic Claude conversation brain
    geminiBrain.js        # Gemini conversation brain (default)
    scriptedBrain.js       # Free, fixed-response brain (no AI cost, for testing)
    contacts.js           # name -> phone number lookup
  public/
    index.html            # mobile-friendly web UI
    manifest.json         # lets you "Add to Home Screen" like an app
```

## Setup

```bash
npm install
cp .env.example .env
# fill in .env with your own credentials — see below
```

You'll need:
- **Twilio account** (twilio.com) — phone number with Voice capability.
  Trial accounts have restrictions (can only call verified numbers, play a
  "press any key" message, etc.) — upgrade (add a payment method) to
  remove these; costs are small (India: ~$0.0075/min).
- **An AI provider** — set `AI_PROVIDER` in `.env` to one of:
  - `gemini` (default, recommended — has a free tier): get a key at
    aistudio.google.com/apikey
  - `claude`: get a key at console.anthropic.com
    (pay-as-you-go, no free tier, but very cheap per call)
  - `scripted`: no key needed, fixed responses only — good for testing the
    Twilio call mechanics without any AI cost
- **ngrok** (or another way to expose your local server publicly) so Twilio
  can reach your webhooks: `ngrok http 3000`, then put that URL in
  `PUBLIC_BASE_URL`. Note: ngrok's free URL changes every restart — update
  `.env` each time.

Add your real contacts in `src/contacts.js` (name -> E.164 phone number,
e.g. `+919876543210`).

## Run

```bash
npm start
```

Then open your ngrok URL (e.g. `https://xxxx.ngrok-free.app`) on your phone
— you'll see a simple form: contact name, message, and a "Make the call"
button. Optionally tap "Add to Home Screen" for an app-like icon.

Or trigger a call directly via API:

```bash
curl -X POST http://localhost:3000/command/direct \
  -H "Content-Type: application/json" \
  -d '{"contactName": "mummy", "message": "I am coming in 5 minutes"}'
```

## Configuration reference (`.env`)

| Variable | Purpose |
|---|---|
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` | Twilio credentials |
| `TWILIO_PHONE_NUMBER` | The number calls are placed from |
| `AI_PROVIDER` | `scripted` \| `gemini` \| `claude` |
| `GEMINI_API_KEY` | Needed if `AI_PROVIDER=gemini` |
| `ANTHROPIC_API_KEY` | Needed if `AI_PROVIDER=claude` |
| `PUBLIC_BASE_URL` | Your ngrok (or deployed) URL, no trailing slash |
| `PORT` | Local server port (default 3000) |

## Notes / next steps

- **Voice**: uses Twilio's built-in `<Gather>` speech recognition + `<Say>`
  text-to-speech (Polly.Aditi, `en-IN`) — simplest reliable path, though
  there's a ~1-2s pause per conversation turn and pronunciation of Hinglish
  is phonetic/approximate rather than native. For lower latency and more
  natural audio, Twilio Media Streams + a dedicated STT/TTS pipeline
  (Deepgram + ElevenLabs) is the upgrade path.
- **Contacts**: currently a hardcoded file. Hook up to a real contacts
  source (phone contacts API, Google Contacts) for production use.
- **Persistence**: call state is in-memory and resets if the server
  restarts. Fine for personal use; swap for Redis/a database for anything
  more serious.
- **Security**: `/command/direct` and `/command` have no authentication —
  anyone with your public URL could trigger calls on your Twilio account.
  Add an API key check before exposing this beyond local testing.
- **Deployment**: currently designed for local + ngrok. For an always-on
  setup, deploy to Render/Railway/Fly.io and set `PUBLIC_BASE_URL` to the
  permanent URL there instead.
