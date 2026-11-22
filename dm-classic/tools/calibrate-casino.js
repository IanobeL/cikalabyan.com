// Offline C3 calibration. Run: node tools/calibrate-casino.js
// --pilot runs 16 games per exact matchup without writing the release artifact.
// No rank-only approximation: every priced deck/policy snapshot is played.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as E from '../engine/index.js';
import { createCardRegistry } from '../services/card-codes.js';
import { hashStr, mix } from '../ai/util.js';
import {
  BETTING_RULES, CASINO_FINGERPRINTS, buildCasinoCatalog, casinoSpec,
  simulateCasino, calibrationStats, priceCasino, readCasinoFingerprints
} from '../services/casino-betting.js';

const root = new URL('../', import.meta.url);
const readJSON = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));

export function calibrationSeed(pairId, phase, ordinal) {
  // Disjoint train/holdout seed ranges, then a bijective uint32 mixer.
  // Paired seats share a seed; phase and ordinal never depend on a result.
  const namespace = hashStr('casino-calibration-v1:' + pairId);
  const value = (namespace + ordinal + (phase === 'holdout' ? 0x80000000 : 0)) >>> 0;
  let x = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

export function sampleMatchup(pair, { engine, phase, games = 512, progress = () => {} }) {
  const wins = [0, 0], pairScores = [], reasons = {};
  let voids = 0, totalActions = 0, totalTurns = 0, digest = 0;
  for (let ordinal = 0; ordinal < games / 2; ordinal++) {
    const pairWins = [0, 0];
    for (const seat of [0, 1]) {
      const spec = casinoSpec(pair, { seed: calibrationSeed(pair.id, phase, ordinal), seat,
        dataVersion: engine.dataVersion });
      const { result, replayDigest } = simulateCasino(spec, { engine, captureLog: false });
      totalActions += result.actions;
      totalTurns += result.turns;
      digest = mix(digest, hashStr(replayDigest));
      if (result.capped || result.winner === null) {
        voids++;
        reasons[result.reason] = (reasons[result.reason] || 0) + 1;
      } else {
        wins[result.winner]++;
        pairWins[result.winner]++;
      }
    }
    if (pairWins[0] + pairWins[1]) pairScores.push(pairWins[0] / (pairWins[0] + pairWins[1]));
    if ((ordinal + 1) % 32 === 0) progress((ordinal + 1) * 2);
  }
  return { ...calibrationStats(wins, voids, pairScores), voidReasons: reasons,
    averageTurns: totalTurns / games, averageActions: totalActions / games,
    replayDigest: digest.toString(16).padStart(8, '0') };
}

function calibratePair(pair, engine, games, pilot, log) {
  const began = performance.now();
  const progress = phase => n => log(`${pair.id} ${phase}: ${n}/${games}`);
  const training = sampleMatchup(pair, { engine, phase: 'training', games, progress: progress('training') });
  const holdout = pilot ? calibrationStats([0, 0], 0)
    : sampleMatchup(pair, { engine, phase: 'holdout', games, progress: progress('holdout') });
  return { ...pair, training, holdout, ...priceCasino(training, holdout), runtimeSeconds: (performance.now() - began) / 1000 };
}

async function parallelSamples(catalog, workers, log) {
  let next = 0;
  const results = new Array(catalog.length);
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < catalog.length) {
      const index = next++;
      // At most two isolated registries/AI searches at once on modest machines.
      results[index] = await new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: { pair: catalog[index] } });
        let result;
        worker.on('message', msg => { if (msg.log) log(msg.log); else result = msg.result; });
        worker.on('error', reject);
        worker.on('exit', code => code || !result ? reject(new Error('Calibration worker failed: ' + code)) : resolve(result));
      });
    }
  }));
  return results;
}

export async function calibrateCasino({ pilot = false, workers = 2, log = console.log } = {}) {
  const start = performance.now();
  const cards = await readJSON('data/cards.json');
  const engine = E.loadRegistry(cards, await readJSON('data/races.json'));
  const registry = createCardRegistry(cards);
  if (!CASINO_FINGERPRINTS) throw new Error('Source fingerprints unavailable');
  const catalog = buildCasinoCatalog({ registry, engine });
  const games = pilot ? 16 : BETTING_RULES.games;
  log(`${catalog.length} exact resolved matchups, ${games} calibration + ${pilot ? 0 : 512} holdout games each.`);
  const matchups = !pilot && workers > 1 ? await parallelSamples(catalog, workers, log)
    : catalog.map(pair => calibratePair(pair, engine, games, pilot, log));
  for (const entry of matchups) {
    log(JSON.stringify({ id: entry.id, eras: entry.eras, entrants: entry.entrants.map(e => [e.personalityId, e.rankId, e.deckId]),
      wins: entry.training.wins, voids: entry.training.voids, odds: entry.oddsHundredths,
      holdoutHold: entry.holdoutHold, eligible: entry.eligible, reason: entry.reason, runtimeSeconds: entry.runtimeSeconds }));
  }
  const fingerprints = await readCasinoFingerprints();
  if (JSON.stringify(fingerprints) !== JSON.stringify(CASINO_FINGERPRINTS)) throw new Error('Sources changed during calibration; rerun before publishing');
  const runtimeSeconds = (performance.now() - start) / 1000;
  if (pilot) {
    log(`Pilot: ${runtimeSeconds.toFixed(1)} seconds. Estimated full run: ${(runtimeSeconds * 1024 / games / 60).toFixed(1)} minutes.`);
    return { matchups, runtimeSeconds };
  }
  let revision = 1;
  try { revision = (await readJSON('data/casino-odds.json')).revision + 1; } catch { /* First artifact. */ }
  const eligible = matchups.filter(c => c.eligible);
  const range = values => values.length ? [Math.min(...values), Math.max(...values)] : null;
  const result = {
    schemaVersion: 1, revision, version: 'casino-odds-v' + revision,
    generatedAt: new Date().toISOString(), generator: 'node tools/calibrate-casino.js',
    method: 'Exact resolved deck/personality/rank snapshots; 256 seeds played in both seat orders (512 games), plus 256 independent holdout seeds in both orders (512 games). Identical snapshots share calibration across legal eras.',
    uncertainty: 'Wilson 95% intervals and paired-seed mean intervals are reported. Release rejects observed positive player expectation in holdout, not every interval crossing zero; true hold is uncertain. Voids refund and are excluded from conditional win probabilities.',
    fingerprints, dataVersion: engine.dataVersion, rules: BETTING_RULES,
    runtime: { seconds: runtimeSeconds, workers, node: process.version, platform: process.platform, games: catalog.length * 1024 },
    summary: { matchups: matchups.length, eligible: eligible.length,
      oddsRangeHundredths: range(eligible.flatMap(c => c.oddsHundredths)),
      estimatedConditionalHoldRange: range(eligible.flatMap(c => c.hold)),
      holdoutConditionalHoldRange: range(eligible.flatMap(c => c.holdoutHold)),
      holdoutHold95Range: range(eligible.flatMap(c => c.holdoutHold95.flat())) },
    matchups
  };
  await writeFile(new URL('data/casino-odds.json', root), JSON.stringify(result, null, 2) + '\n');
  log(JSON.stringify({ ...result.summary, runtimeSeconds, version: result.version }));
  return result;
}

if (!isMainThread && workerData?.pair) {
  const engine = E.loadRegistry(await readJSON('data/cards.json'), await readJSON('data/races.json'));
  const result = calibratePair(workerData.pair, engine, 512, false, log => parentPort.postMessage({ log }));
  parentPort.postMessage({ result });
} else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.some(arg => !['--pilot', '--workers=1', '--workers=2'].includes(arg))) throw new Error('Usage: node tools/calibrate-casino.js [--pilot] [--workers=1|2]');
  await calibrateCasino({ pilot: args.includes('--pilot'), workers: args.includes('--workers=1') ? 1 : 2 });
}
