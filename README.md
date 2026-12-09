# Greyhawk Attack Sounds

Brief, varied weapon and spell sounds for Foundry VTT 14 and D&D5e 5.3.3.
The 0.2.x sound engine was tested live with Foundry 14.364, D&D5e 5.3.3 and
RSReforged 4.13.4. The 0.3.0 AI path has 15 passing automated tests and five
passing live JEV smoke cases (cold, lightning, healing, renamed bow, quiet check).
Their cached replay made zero extra API calls. Hosted integration and multiplayer
validation of the new AI path are pending.

## Optional AI matching (0.3.0)

With **Use cached AI sound matching** enabled, new abilities, spells, attacks and
checks are classified from their description and mechanics using JEV through
OpenRouter's typed **Decisions API**. It chooses one of the recorded sound pools
or **Silent**. Matching is semantic; variation among recordings remains random.
The AI cannot create audio or invent arbitrary file paths. Unknown checks may
correctly stay silent if the existing audio pack has no appropriate recording.

The OpenRouter key lives in a separate server-side service. Stock Foundry modules
execute in player browsers, so the module itself does not store that key. See
[the Docker/SSH deployment guide](https://github.com/philip-niewold/greyhawk-attack-sounds/blob/codex/ai-sound-classifier/service/README.md) for running the companion
behind your Foundry HTTPS proxy. No key is required to install or use rule matching.

After deploying the service, open the Sound Library, save its separate service
token on the active GM's browser, set the service endpoint in Game Settings, and
enable AI matching. This explicitly enables sending action names, descriptions,
and mechanics to OpenRouter/its model provider. Audio files, roll outcomes, target
information and chat history are not included as separate fields. Descriptions
may themselves contain campaign details; they are the text used for matching.

- The active connected GM handles new classifications, including player actions.
  Configure the service token on that GM's browser. With no GM online, rule
  matching remains available, but new AI classifications do not run.
- Successful decisions, including **Silent**, are saved in world settings under
  a content fingerprint and reused after reloads and across copies of an item.
  Different activities or changed action descriptions/mechanics get new keys.
- **Recent actions** in the GM Sound Library supports **Reclassify with AI**,
  **Save custom choice**, and **Preview choice**. Use **Refresh actions** after
  playing new actions. Recent descriptions live on that GM browser; only hashed
  keys and sound decisions are stored in the shared world cache.
- Item-name/identifier overrides take priority over AI and per-action assignments.
  Remove such an override if you want the AI assignment to apply to that item.
- A cached choice is used without a model request. The server also persists a
  cache, and concurrent requests for the same action share one model call.
  Model/prompt changes do not silently replace world assignments; reclassify to
  update a saved decision. Manual edits made during an AI request win the race.
- A new action can take several seconds on its first use. Responses older than
  eight seconds are saved for next time without playing a late cue. Failed AI
  requests fall back to existing rules and have a one-minute per-action cooldown;
  errors are not cached as successful classifications.
- All usage-card features can now reach matching, including non-attack abilities
  previously filtered out. Checks can be enabled/disabled independently. Damage
  follow-ups and linked attack/check cards still do not add another sound.

The service defaults to `typesafe/jev-1.14`. Its API key, model, authentication token
and persistent storage are configured on the server, not in world settings.

## Install

In Foundry Setup, open **Add-on Modules → Install Module**, paste this Manifest URL,
then click Install:

```text
https://github.com/philip-niewold/greyhawk-attack-sounds/releases/latest/download/module.json
```

Open your world and enable **Greyhawk Attack Sounds** in Module Management.
Future code updates use Foundry's normal module-update mechanism. The module
does not need to be listed in Foundry's searchable public directory to install
through its manifest URL.

## Install your private audio

The public repository and GitHub release contain **code and a catalog, with no
audio recordings**. Supply your own licensed sound pack. The current catalog
maps 71 recordings across 31 sound pools.

1. Extract your private `greyhawk-attack-sounds-private-audio.zip` on your PC.
2. Log into the hosted Foundry world as a GM.
3. Open **Game Settings → Greyhawk Attack Sounds → Open Sound Library**.
4. Click **Upload private sound pack** and select all 71 `.ogg` files from the
   extracted `greyhawk-attack-sounds-audio` folder. Do not select `provenance.json`.
5. Wait for **71/71 sounds installed**, then preview Bow, Fire Bolt and Healing.

The uploader uses Foundry's standard upload permission and API. It creates
`Data/greyhawk-attack-sounds-audio/` on the **hosted server**, skips existing files,
and can resume an interrupted upload. It does not upload anything to GitHub.
Foundry module updates leave this separate audio directory intact. Back up this
directory along with your Foundry user data. With filesystem access you can
also extract that folder directly into the server's `Data` directory.

“Private” means separately supplied and absent from the public GitHub release.
Audio is served by Foundry to clients for playback using Foundry's normal asset
access rules; the module adds no access-control layer to those files.
Retain the original sound licenses. This repository does not grant audio rights.

## How it works

- One brief cue per attack or spell **use**, when its usage card is created.
- Linked attack rolls, damage rolls and chat redraws do not double-play that cue.
  Re-rolling from the same sounded usage card stays silent; use the item again
  for another cue. Canceling a later roll dialog does not undo the initial cue.
- Standalone attack messages also play when they have no sounded usage card.
- RSReforged's usage-card flow is supported by design; merged damage updates
  stay silent. There are no additional module dependencies.
- Each pool cycles through every take before refilling, with no immediate repeat.
  Bags are per initiating browser, reset on reload, and the chosen take is stored
  on the message so all eligible recipients receive the same take.
- Whisper/blind visibility is respected. Historical messages do not replay.
- GM volume, personal volume/mute, and Foundry's Interface channel control audio.
- Audio files are mono OGG, at most three seconds, with leading silence removed,
  normalized loudness and a short fade at the duration cap.

Without AI, matching uses an explicit item override first, then named spells, damage types
and spell school. Weapon matching uses base-weapon metadata before display
names. Unknown weapons use a slash; non-spell features are silent unless they
use an attack activity or have a manual override. The library editor accepts custom relative Foundry paths
and can silence individual items.

Crossbow currently reuses bow audio; thunder uses magic impacts; radiant uses
purification; acid/poison uses an injection cue. These fallbacks are labeled in
the library. A separate thrown-axe pool is available for manual overrides.

## Development

```sh
npm test
python tools/build-library.py --public-only
python tools/build-library.py --source /path/to/licensed/soundscapes
node tools/preview-server.mjs
```

The builder needs Python, ffmpeg and ffprobe. It reads sibling `attacks` and
`spells` folders without modifying originals. Its default is the author's local
sound library. Audio and provenance outputs are ignored by Git.

The builder writes a public module ZIP and a **local-only private audio ZIP** to
the parent workspace's `dist` directory. Only the public module ZIP and
`module.json` belong in a GitHub release. Public packaging uses an explicit
allowlist. See [REFERENCES.txt](REFERENCES.txt) for design references.

The software is MIT licensed; audio is excluded. No telemetry or external audio
service is used.
