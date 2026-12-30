// Offline protocol generation only. Print selected fields, never profile contents.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {cliPath} from '../../models.mjs';

const work = mkdtempSync(join(import.meta.dirname, 'schema-fixture-'));
try {
  const home = join(work, 'home');
  const tmp = join(work, 'tmp');
  mkdirSync(home);
  mkdirSync(tmp);
  const options = {cwd: work, windowsHide: true, timeout: 60000, encoding: 'utf8',
    env: {...process.env, CODEX_HOME: home, TEMP: tmp, TMP: tmp, TMPDIR: tmp}};
  const inventory = [];
  for (const [role, exe] of [['selected', cliPath()], ['packaged', process.env.STUDIO_BOARD_CLI]]) {
    if (!exe || !existsSync(exe)) {
      inventory.push({role, status: 'unavailable'});
      continue;
    }
    const out = join(work, role);
    const version = execFileSync(exe, ['--version'], options).trim();
    execFileSync(exe, ['app-server', 'generate-json-schema', '--experimental', '--out', out], options);
    const schema = name => JSON.parse(readFileSync(join(out, 'v2', name + '.json'), 'utf8'));
    const config = schema('ConfigReadResponse').definitions;
    const admin = schema('ConfigRequirementsReadResponse').definitions.ConfigRequirements.properties;
    const directFields = name => Object.keys(schema(name).properties ?? {});
    inventory.push({
      role, exe, version, searchModes: config.WebSearchMode.enum,
      hostedSearchOptions: Object.keys(config.WebSearchToolConfig.properties),
      policyFields: Object.keys(admin).filter(k => /^(allowed(WebSearch|Sandbox|Approval|Permission|Windows)|featureRequirements$|network$)/.test(k)),
      responses: Object.fromEntries(['ThreadStartResponse', 'ThreadResumeResponse', 'TurnStartParams'].map(name =>
        [name, directFields(name).filter(k => /search|sandbox|approvalPolicy|cwd|ermission|runtimeWorkspaceRoots/i.test(k))])),
      configReadParameters: directFields('ConfigReadParams')
    });
  }
  console.log(JSON.stringify(inventory, null, 2));
} finally {
  rmSync(work, {recursive: true, force: true, maxRetries: 3});
}
