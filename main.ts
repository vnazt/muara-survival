// MUARA: Pasang Surut — Tidal Delta Survival: the hand-in program for the make.fun
// best-survival-game bounty. The game itself is the static site under game/ (game/index.html
// and its ES modules, vanilla canvas, no network). This program copies game/ and
// screenshots/ from beside itself to /output and writes /output/dossier.json with the
// kit's buildDossier, so the judge reads exactly what was played. Outside the grader,
// MAKEFUN_OUTPUT_DIR stands in for /output:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Serve the game locally with `node serve.ts`, then open http://localhost:8080.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps, so this program refuses exactly what the scorer would refuse:
// at most 4 screenshots of 256 KiB, at most 993 entries and 48 MiB under game/, paths of
// at most 1000 bytes, and a 160 KiB dossier text.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('MUARA handed in: game/, screenshots/ and dossier.json written to', out);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error('MUARA hand-in refused:', err.message);
  process.exitCode = 1;
}
