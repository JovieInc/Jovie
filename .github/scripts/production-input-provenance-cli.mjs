import { readFileSync } from 'node:fs';

export function runInputProvenanceCli({
  generateSbom,
  captureInputs,
  captureArtifact,
  bindDeployment,
}) {
  const [phase, output, prior] = process.argv.slice(2);
  const root = process.cwd(),
    sha = process.env.EXPECTED_SHA;
  if (phase === 'sbom') generateSbom(root, sha, output);
  else if (phase === 'inputs')
    captureInputs(root, sha, output, prior, {
      os: process.env.RUNNER_OS,
      arch: process.env.RUNNER_ARCH,
      name: process.env.RUNNER_NAME,
      environment: process.env.RUNNER_ENVIRONMENT,
      image: process.env.RUNNER_IMAGE ?? process.env.ImageOS,
      configGeneration: process.env.CONFIG_GENERATION,
    });
  else if (phase === 'artifact') {
    const receipt = captureArtifact(root, sha, prior, output, process.argv[5]);
    process.stdout.write(receipt.digest + ' ' + receipt.artifact.digest + '\n');
  } else if (phase === 'bind')
    bindDeployment(
      root,
      sha,
      prior,
      JSON.parse(readFileSync(0, 'utf8')),
      output
    );
  else throw new Error('Expected sbom, inputs, artifact or bind phase');
}
