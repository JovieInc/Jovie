import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../', import.meta.url));
const dist = join(app, 'dist');
const release = join(app, 'release');
const shortSha = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: app,
  encoding: 'utf8',
})
  .trim()
  .slice(0, 12);

for (const script of ['build.mjs', 'check-artifact.mjs']) {
  execFileSync(process.execPath, [join(app, 'scripts', script)], {
    cwd: app,
    stdio: 'inherit',
  });
}

const { version } = JSON.parse(
  readFileSync(join(dist, 'manifest.json'), 'utf8')
);
assert.match(version, /^\d+(?:\.\d+){0,3}$/, 'Invalid Chrome manifest version');
const filename = `jovie-chrome-extension-${version}-${shortSha}.zip`;
const archive = execFileSync(
  'python3',
  [
    '-c',
    `import io, pathlib, sys, zipfile
root = pathlib.Path(sys.argv[1])
output = io.BytesIO()
with zipfile.ZipFile(output, 'w') as bundle:
    for path in sorted(root.rglob('*'), key=lambda p: p.relative_to(root).as_posix()):
        relative = path.relative_to(root)
        if not path.is_file() or any(
            part in {'test', 'tests', '__tests__'} or part.endswith('.map')
            or '.test.' in part or '.spec.' in part for part in relative.parts
        ):
            continue
        entry = zipfile.ZipInfo(relative.as_posix(), (1980, 1, 1, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        bundle.writestr(entry, path.read_bytes())
sys.stdout.buffer.write(output.getvalue())`,
    dist,
  ],
  { maxBuffer: 16 * 1024 * 1024 }
);
const digest = createHash('sha256').update(archive).digest('hex');

mkdirSync(release, { recursive: true });
writeFileSync(join(release, filename), archive);
writeFileSync(join(release, `${filename}.sha256`), `${digest}  ${filename}\n`);
console.log(`Dogfood archive: ${join(release, filename)} (${digest})`);
