/** 1×1 PNG for Operator Inbox pen-draft story captures (JOV-16947). */
export const LINEAR_UPLOAD_STORYBOOK_ASSET =
  '/api/admin/hud/linear-upload/asset/c4f0f8d0-pen-draft-chat-pitch-cards.png';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** Serves the stub PNG in Storybook dev so captures avoid 404 console noise. */
function linearUploadImageStubPlugin() {
  const body = Buffer.from(TINY_PNG_BASE64, 'base64');
  const prefix = '/api/admin/hud/linear-upload/';
  return {
    name: 'jovie-storybook-linear-upload-stub',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        if (!url.startsWith(prefix)) return next();
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'no-store');
        res.end(body);
        return undefined;
      });
    },
  };
}

/** Wire the Linear upload stub without growing `.storybook/main.ts`. */
export function applyStorybookLinearUploadStub(config) {
  config.plugins = [...(config.plugins ?? []), linearUploadImageStubPlugin()];
  return config;
}
