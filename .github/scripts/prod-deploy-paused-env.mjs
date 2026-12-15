/** Shared env parsing for prod deploy pause skip (no prod monitor HTTP). */

export function prodDeployPausedSkipFromEnv(env = process.env) {
  const flag = env.PROD_DEPLOY_PAUSED_SKIP?.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(flag)) return true;
  if (['0', 'false', 'no', 'off'].includes(flag)) return false;
  try {
    const raw = env.PROD_DEPLOY_PAUSED_GATE_JSON?.trim();
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return (
      parsed?.schema === 'jovie-prod-deploy-paused-gate/v1' &&
      parsed.skipProdHttp === true
    );
  } catch {
    return false;
  }
}

export function writeProdDeployPausedSkipBindResult(stdout = process.stdout) {
  stdout.write(
    `${JSON.stringify({
      bound: false,
      reason: 'prod-deploy-paused-skip',
      skipped: true,
    })}\n`
  );
}
