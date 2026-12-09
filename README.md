# Greyhawk Attack Sounds

Brief, varied weapon and spell sounds for Foundry VTT 14 and D&D5e 5.3.3.
This is an early development release. Automated checks and a standalone UI
preview have been tested; live multiplayer validation is still required.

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

Matching uses an explicit item override first, then named spells, damage types
and spell school. Weapon matching uses base-weapon metadata before display
names. Unknown weapons use a slash; non-spell features are silent unless they
use an attack activity. The library editor accepts custom relative Foundry paths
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
