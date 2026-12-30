import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { renderDraft } from '@/lib/playlist-drafts/document';

const cover = new URL('./ferry.svg', import.meta.url).href;

export function DraftFrame({
  open = false,
  long = false,
}: {
  readonly open?: boolean;
  readonly long?: boolean;
}) {
  const html = renderDraft({
    title: long
      ? 'Where the ferry turns 🌊 '.repeat(10)
      : 'After the Last Ferry',
    curator: 'Indigo Vale',
    playlistId: 'ExamplePlaylist0000001',
    nonce: 'example',
    cover,
  }).replace(
    'src="https://open.spotify.com/embed/playlist/ExamplePlaylist0000001"',
    `srcdoc="<body style='color-scheme:dark;font:14px system-ui;text-align:center;padding:30px'>Spotify player unavailable offline</body>"`
  );
  return (
    <iframe
      className='block h-dvh w-full border-0'
      title='Private draft'
      srcDoc={html}
      onLoad={event => {
        if (open)
          event.currentTarget.contentDocument
            ?.querySelector<HTMLButtonElement>('.submit button')
            ?.click();
      }}
    />
  );
}

const meta = {
  title: 'Playlists/Private Draft',
  excludeStories: ['DraftFrame'],
  component: DraftFrame,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof DraftFrame>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Populated: Story = {};
export const ExtendedTitle: Story = { args: { long: true } };
