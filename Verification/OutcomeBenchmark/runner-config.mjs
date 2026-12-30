import {mkdirSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const baseline = '3bc8ccc2582b059f579607bb18c01857ab4e6df2';
export const benchmark = dirname(fileURLToPath(import.meta.url));
export const repo = resolve(benchmark, '..', '..');
export const dependencies = join(repo, 'node_modules');
export const repetitions = 3;

export function sandboxArgs(profile, canSpawn = false) {
  return [
    '--permission',
    `--allow-fs-read=${benchmark}`,
    `--allow-fs-read=${dependencies}`,
    `--allow-fs-write=${profile}`,
    ...(canSpawn ? ['--allow-child-process'] : []),
  ];
}

export function profileEnvironment(profile) {
  const home = join(profile, 'home');
  const temp = join(profile, 'tmp');
  mkdirSync(home);
  mkdirSync(temp);
  return {
    STUDIO_BOARD_DATA: profile,
    CODEX_HOME: join(home, 'codex'),
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: home,
    APPDATA: home,
    TMP: temp,
    TEMP: temp,
    TMPDIR: temp,
    PATH: '',
    ...(process.env.SystemRoot ? {SystemRoot: process.env.SystemRoot} : {}),
  };
}
