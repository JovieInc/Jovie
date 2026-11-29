import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli } from './cli.js';
import { applyProxyFromEnv } from './proxy-env.js';

const sink = () => {
  let output = '';
  return {
    output: {
      write: (chunk: string) => {
        output += chunk;
      },
    },
    text: () => output,
  };
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("artists' agents see only the public surface", () => {
  it('keeps operator and mesh commands out of plain help', async () => {
    vi.stubEnv('JOVIE_MESH_TOKEN', '');
    vi.stubEnv('FLEET_AUDIT_READ_TOKEN', '');
    const help = sink();
    await runCli(['--help'], { stdout: help.output, workerToken: '' });
    expect(help.text()).not.toContain('mesh send');
    expect(help.text()).not.toContain('FLEET_AUDIT_READ_TOKEN');
  });

  it('shows operator and mesh commands with --fleet', async () => {
    const help = sink();
    await runCli(['--help', '--fleet'], { stdout: help.output });
    expect(help.text()).toContain('mesh send <message>');
    expect(help.text()).toContain('FLEET_AUDIT_READ_TOKEN');
  });
});

describe('proxy warning', () => {
  it('stays quiet when Node already applies the proxy variables', () => {
    const stderr = sink();
    applyProxyFromEnv(
      {},
      { HTTPS_PROXY: 'http://proxy:8080', NODE_USE_ENV_PROXY: '1' },
      stderr.output,
      '22.23.5'
    );
    expect(stderr.text()).toBe('');
  });

  it('names the setting that turns proxy support on', () => {
    const stderr = sink();
    applyProxyFromEnv(
      {},
      { HTTPS_PROXY: 'http://proxy:8080' },
      stderr.output,
      '22.23.5'
    );
    expect(stderr.text()).toContain('NODE_USE_ENV_PROXY=1');
  });
});
