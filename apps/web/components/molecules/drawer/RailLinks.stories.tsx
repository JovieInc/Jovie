import { ListRow, Primary } from './RailLinks';

const meta = { title: 'Molecules/Drawer/RailLinks', component: ListRow };
export const Connected = {
  args: {
    row: {
      provider: 'spotify',
      label: 'Spotify',
      url: 'https://example.com/music',
    },
  },
};
export default meta;
export const Empty = {
  render: () => <Primary primary={{ kind: 'value', value: '' }} />,
};
export const LongContent = {
  args: { row: { ...Connected.args.row, label: 'Night Ferry '.repeat(12) } },
};
export const Rtl = {
  render: () => (
    <div dir='rtl'>
      <ListRow row={{ ...Connected.args.row, label: 'موسيقى' }} />
    </div>
  ),
};
