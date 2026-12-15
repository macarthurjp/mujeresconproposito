// Publica una actualización OTA de iOS en el canal «testflight», o se detiene. La ejecuta .github/workflows/ota-testflight.yml,
// para poder lanzarla desde el celular (2026-12-15). No toca otros canales, la App Store, Supabase ni Android.
//   cd mobile && node scripts/ota-testflight.mjs [--comprobar] [--reemplazar]      necesita EXPO_TOKEN
// OJO: la compilación «testflight» usa a propósito los datos REALES (EXPO_PUBLIC_TESTFLIGHT_BACKEND=produccion, ver src/lib/entorno.ts).
// runtimeVersion usa la política appVersion: Expo entregaría la OTA aunque el código nativo hubiera cambiado. Por eso aquí se
// comparan las huellas nativas del commit de la compilación y de este, calculadas en la misma máquina.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

const CANAL = 'testflight', SERVIDOR = 'https://jkunywiyiyidhyodsbfh.supabase.co';
const soloComprobar = process.argv.includes('--comprobar'), reemplazar = process.argv.includes('--reemplazar');
const nota = (t) => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${t}\n\n`); };
const parar = (t) => { nota(`❌ ${t}\n\nNo se ha publicado nada.`); process.exit(1); };
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const eas = process.env.EAS_BIN ? [process.env.EAS_BIN] : ['npx', '--yes', 'eas-cli@28.3.1'];
const easRun = (args, env) => run(eas[0], [...eas.slice(1), ...args], { env });
const json = (t) => { const i = t.search(/[[{]/); if (i < 0) throw new Error('Respuesta sin JSON'); return JSON.parse(t.slice(i)); };
const git = (...args) => run('git', args).trim();
const contiene = (commit, head) => { try { git('merge-base', '--is-ancestor', commit, head); return true; } catch { return false; } };

if (!process.env.EXPO_TOKEN) parar('Falta el secreto EXPO_TOKEN en el repositorio.');
const head = git('rev-parse', 'HEAD'), titulo = git('log', '-1', '--format=%s');
nota(`Commit \`${head.slice(0, 7)}\` · ${titulo}`);

try {
  // 1. Las mismas variables que la compilación: una OTA no lee eas.json.
  const carpeta = mkdtempSync(join(tmpdir(), 'ota-'));
  easRun(['env:pull', '--environment', 'production', '--path', join(carpeta, 'eas.env'), '--non-interactive'], process.env);
  const perfil = JSON.parse(readFileSync('eas.json', 'utf8')).build[CANAL];
  if (perfil?.channel !== CANAL) parar('El perfil «testflight» de eas.json no usa su canal.');
  const env = { ...process.env, ...parseEnv(readFileSync(join(carpeta, 'eas.env'), 'utf8')), ...perfil.env, EXPO_TOKEN: process.env.EXPO_TOKEN };
  if (env.EXPO_PUBLIC_APP_ENV !== 'testflight' || env.EXPO_PUBLIC_TESTFLIGHT_BACKEND !== 'produccion') parar('Las variables no son las de la compilación de TestFlight.');

  // 2. La última compilación de TestFlight debe tener el mismo código nativo.
  const build = json(easRun(['build:list', '--platform', 'ios', '--channel', CANAL, '--status', 'finished', '--limit', '1', '--json', '--non-interactive'], env))[0];
  if (!build) parar('No hay ninguna compilación terminada en el canal «testflight».');
  const nombre = `${build.appVersion} (${build.appBuildVersion})`;
  const version = JSON.parse(readFileSync('app.json', 'utf8')).expo.version, runtime = build.runtime?.version ?? build.runtimeVersion;
  if (runtime !== version) parar(`La compilación ${nombre} usa la versión ${runtime} y este código la ${version}: hace falta una compilación nueva.`);
  if (!build.gitCommitHash || !contiene(build.gitCommitHash, head)) parar(`La compilación ${nombre} sale del commit \`${build.gitCommitHash ?? 'desconocido'}\`, que no está en esta rama: no se puede comprobar el código nativo.`);
  const huella = (cwd) => json(run('npx', ['expo-updates', 'fingerprint:generate', '--platform', 'ios'], { cwd, env })).hash;
  const copia = join(carpeta, 'compilacion');
  git('worktree', 'add', '--detach', copia, build.gitCommitHash);
  run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: join(copia, 'mobile') });
  const antes = huella(join(copia, 'mobile')), ahora = huella(process.cwd());
  git('worktree', 'remove', '--force', copia);
  if (antes !== ahora) parar(`El código nativo cambió desde la compilación ${nombre}: hace falta una compilación nueva.`);
  nota(`✅ Compatible con la compilación ${nombre}, commit \`${build.gitCommitHash.slice(0, 7)}\`.`);

  // 3. No tapar una actualización hecha con trabajo que no está en esta rama.
  let actual = null;
  try { actual = json(easRun(['update:list', '--branch', CANAL, '--platform', 'ios', '--runtime-version', runtime, '--limit', '1', '--json', '--non-interactive'], env)).currentPage?.[0] ?? null; }
  catch (e) { if (!/Could not find (a )?branch/.test(`${e.stderr ?? ''}${e.message}`)) throw e; }
  if (actual) {
    const v = json(easRun(['update:view', actual.group, '--json'], env));
    const commit = (Array.isArray(v) ? v : v.updates ?? [v])[0]?.gitCommitHash;
    nota(`Actualización actual: grupo \`${actual.group}\`, commit \`${commit ?? 'desconocido'}\`, ${actual.message ?? ''}`);
    if (!(commit && contiene(commit, head)) && !reemplazar) parar('Sale de un commit que no está en esta rama: publicar podría quitar trabajo. Para aceptarlo, vuelve a lanzarlo con «reemplazar».');
  } else nota('Todavía no hay ninguna actualización para esta versión.');

  // 4. Se genera el paquete una vez, se revisa y se publica ese mismo.
  const dist = join(carpeta, 'dist');
  run('npx', ['expo', 'export', '--platform', 'ios', '--output-dir', dist, '--clear'], { env });
  const archivos = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? archivos(p) : [p]; });
  const paquetes = archivos(dist).filter((p) => /\.(hbc|js)$/.test(p)).map((p) => readFileSync(p));
  if (!paquetes.some((b) => b.includes(SERVIDOR))) parar('El paquete no contiene la dirección del servidor.');
  nota('✅ Paquete generado para la compilación de TestFlight (datos reales).');
  if (soloComprobar) { nota('Solo comprobación: no se ha publicado nada.'); process.exit(0); }

  const r = json(easRun(['update', '--channel', CANAL, '--environment', 'production', '--platform', 'ios', '--skip-bundler', '--input-dir', dist,
    '--message', `${head.slice(0, 7)} ${titulo}`.slice(0, 200), '--json', '--non-interactive'], env))[0];
  nota(`🚀 Publicada en \`${CANAL}\`: grupo \`${r.group}\`, actualización \`${r.id}\`, versión ${r.runtimeVersion}.`);
  if (r.runtimeVersion !== runtime) { nota('⚠️ Su versión no es la de la compilación: los teléfonos no la recibirán.'); process.exit(1); }
  nota('En el iPhone: abre la app, espera unos segundos, ciérrala del todo y vuelve a abrirla.');
} catch (e) {
  nota(`❌ Error: ${e.message.split('\n')[0]}\n\n${String(e.stderr ?? '').slice(-1500)}\n\nRevisa el mensaje antes de repetirlo.`);
  process.exit(1);
}
