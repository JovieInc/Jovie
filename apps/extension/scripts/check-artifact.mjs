import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Script } from 'node:vm';
import ts from 'typescript';
import { validPlaywrightPng } from '../../../scripts/lib/playwright-png.mjs';

const dist = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL('../dist/', import.meta.url));
const root = pathToFileURL(`${resolve(dist)}${sep}`);

function artifactUrl(reference, parent = root) {
  const url = new URL(reference, parent);
  assert.equal(url.protocol, 'file:', `${reference} must be a local file`);
  const pathname = fileURLToPath(url);
  const location = relative(dist, pathname);
  assert(
    location &&
      location !== '..' &&
      !location.startsWith(`..${sep}`) &&
      !isAbsolute(location),
    `${reference} from ${parent.pathname} must stay inside dist`
  );
  return url;
}

function artifact(reference, parent = root) {
  const url = artifactUrl(reference, parent);
  return { url, source: readFileSync(url, 'utf8') };
}

function checkIcons(icons, label) {
  for (const size of [16, 48, 128]) {
    assert.equal(
      typeof icons?.[size],
      'string',
      `${label} needs a ${size}px icon`
    );
  }
  for (const [size, path] of Object.entries(icons)) {
    assert.match(size, /^[1-9]\d*$/, `${label} has an invalid icon size`);
    assert.match(path, /\.png$/, `${label} ${size}px icon must be a PNG`);
    const bytes = readFileSync(artifactUrl(path));
    assert(validPlaywrightPng(bytes), `${path} is not a valid PNG`);
    assert(
      bytes.readUInt32BE(16) === Number(size) &&
        bytes.readUInt32BE(20) === Number(size),
      `${path} must be ${size}×${size}px`
    );
  }
}

// Sites whose terms bar combining their service with outside software.
// DistroKid: https://distrokid.com/terms (Sep 24 2026), restrictions on use.
const BARRED_HOSTS = ['distrokid.com'];

const visited = new Set();
function checkModule(reference, parent = root) {
  const { url, source } = artifact(reference, parent);
  assert.match(url.pathname, /\.js$/, `Expected a JavaScript module: ${url}`);
  if (visited.has(url.pathname)) return;
  visited.add(url.pathname);

  for (const { fileName } of ts.preProcessFile(source, true).importedFiles) {
    assert.match(
      fileName,
      /^\.\.?\//,
      `${url.pathname} imports a non-relative module: ${fileName}`
    );
    checkModule(fileName, url);
  }
}

const manifest = JSON.parse(artifact('manifest.json').source);
assert.equal(manifest.manifest_version, 3);
for (const pattern of [
  ...(manifest.host_permissions ?? []),
  ...(manifest.optional_host_permissions ?? []),
  ...(manifest.content_scripts ?? []).flatMap(script => script.matches ?? []),
]) {
  const barred = BARRED_HOSTS.find(host => pattern.includes(host));
  assert(!barred, `${pattern}: the terms of ${barred} bar this extension`);
}
checkIcons(manifest.icons, 'Manifest icons');
checkIcons(manifest.action?.default_icon, 'Toolbar icons');
assert.equal(manifest.background?.type, 'module');
assert(manifest.background.service_worker, 'Manifest needs a service worker');
checkModule(manifest.background.service_worker);

assert(manifest.side_panel?.default_path, 'Manifest needs a side panel');
const panel = artifact(manifest.side_panel.default_path);
let moduleScripts = 0;
for (const [tag, kind] of panel.source.matchAll(/<(script|link)\b[^>]*>/gi)) {
  if (kind.toLowerCase() === 'script') {
    const src = tag.match(/\ssrc=["']([^"']+)["']/i)?.[1];
    assert(src, 'Side-panel scripts must be local files');
    assert.match(tag, /\stype=["']module["']/i);
    checkModule(src, panel.url);
    moduleScripts += 1;
  } else {
    const href = tag.match(/\shref=["']([^"']+)["']/i)?.[1];
    if (href) artifact(href, panel.url);
  }
}
assert(moduleScripts > 0, 'Side panel needs a module script');

let contentScripts = 0;
for (const script of manifest.content_scripts ?? []) {
  for (const stylesheet of script.css ?? []) artifact(stylesheet);
  for (const filename of script.js ?? []) {
    new Script(artifact(filename).source, { filename });
    contentScripts += 1;
  }
}
assert(contentScripts > 0, 'Manifest needs a classic content script');

console.log(
  'MV3 artifact contract passed (manifest, icons, panel assets, module graph, classic content script)'
);
