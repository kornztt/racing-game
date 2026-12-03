// Sunset Coast Grand Prix — the hand-in program.
//
// Node 22, standard library only. It gathers the game and its screenshots
// from beside this file into the output directory and asks the vendored
// make.fun library to write /output/dossier.json from exactly those files.
//
// It deliberately never removes anything: the grader runs it as uid 65534
// with a read-only repository, where deleting the output directory itself
// would need write permission on its parent and fail. Creating directories
// and copying files is all it needs, so that is all it does.
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function handIn() {
  mkdirSync(outputDir, { recursive: true });

  const gameInRepo = join(repoRoot, 'game');
  const gameInOutput = join(outputDir, 'game');
  cpSync(gameInRepo, gameInOutput, { recursive: true });

  const shotsInRepo = join(repoRoot, 'screenshots');
  const shotsInOutput = join(outputDir, 'screenshots');
  mkdirSync(shotsInOutput, { recursive: true });
  if (existsSync(shotsInRepo)) {
    cpSync(shotsInRepo, shotsInOutput, { recursive: true });
  }

  const dossier = buildDossier(outputDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
  });
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`handed in: game/ + screenshots/ + dossier.json (${dossier.length} bytes) -> ${outputDir}`);
}

handIn();
