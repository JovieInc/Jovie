import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient } from '@tanstack/react-query';
import { expect, userEvent, within } from 'storybook/test';
import type {
  WorkRef,
  WorkVersionStackView,
} from '@/lib/library/version-stacks';
import { LibraryAddVersion } from './LibraryAddVersion';

const WORK_REF: WorkRef = {
  workType: 'release',
  workId: '7f3c2a10-4b6e-4d2a-9c1e-5a8b0d3f6e21',
};

const MIX_ID = '0b6d1c52-8e7a-4f31-a2d9-3c5e7f9a1b04';

const STACK: WorkVersionStackView = {
  work: WORK_REF,
  stackId: 'stack-1',
  source: 'stack',
  versions: [
    {
      id: MIX_ID,
      versionNumber: 2,
      role: 'mix',
      kind: 'audio',
      stemLabel: null,
      parentVersionId: null,
      origin: 'recorded',
      fileName: 'mix.wav',
      mimeType: 'audio/wav',
      sizeBytes: 1,
      durationMs: null,
      storageUrl: 'https://cdn.invalid/mix.wav',
      checksumSha256: null,
      authorUserId: null,
      createdAt: null,
      implicit: false,
      isMaster: false,
      isDefault: true,
    },
  ],
  groups: [],
  master: null,
};

const audioFile = (name = 'Take Me Over (Mix 3).wav') =>
  new File([new Uint8Array([82, 73, 70, 70])], name, { type: 'audio/wav' });

const meta = {
  title: 'Library/LibraryAddVersion/States',
  component: LibraryAddVersion,
  parameters: { layout: 'padded' },
  args: {
    workRef: WORK_REF,
    view: STACK,
    queryClient: new QueryClient(),
  },
  decorators: [
    function LibraryFrameDecorator(Story) {
      return (
        <div className='w-full max-w-md bg-page p-4 text-primary-token'>
          <Story />
        </div>
      );
    },
  ],
} satisfies Meta<typeof LibraryAddVersion>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: the work has no versions, so only the add row renders. */
export const EmptyNoVersions: Story = {
  args: { view: { ...STACK, source: 'empty', versions: [], groups: [] } },
};

/** Error: saving a picked file fails and the row reports it inline. */
export const ErrorSaveFailed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(
      canvas.getByTestId('library-add-version-input'),
      audioFile()
    );
    await userEvent.click(canvas.getByTestId('library-add-version-save'));
    await expect(
      await canvas.findByTestId('library-add-version-notice')
    ).toBeVisible();
  },
};

/** Partial: a file is chosen but no role is selected yet. */
export const PartialFileWithoutRole: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(
      canvas.getByTestId('library-add-version-input'),
      audioFile()
    );
    await expect(canvas.getByTestId('library-add-version-role')).toHaveValue(
      ''
    );
    await expect(
      canvas.getByTestId('library-add-version-save')
    ).toHaveTextContent('Save Version');
  },
};

/** Long content: a long file name truncates inside the form. */
export const LongContentFileName: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(
      canvas.getByTestId('library-add-version-input'),
      audioFile(
        'Take Me Over (Final Mastered Mix 3) — 2026 Remaster From The Original Session Tapes.wav'
      )
    );
    await expect(
      canvas.getByTestId('library-add-version-file')
    ).toBeInTheDocument();
  },
};

/** Offline: the upload cannot reach storage and reports it inline. */
export const OfflineUpload: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(
      canvas.getByTestId('library-add-version-input'),
      audioFile()
    );
    await userEvent.click(canvas.getByTestId('library-add-version-save'));
    await expect(
      await canvas.findByTestId('library-add-version-notice')
    ).toBeVisible();
  },
};

/** Permission denied: the surface is read-only for this viewer. */
export const PermissionDeniedDisabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByTestId('library-add-version-row')
    ).toBeDisabled();
  },
};

/** Rtl: the row and form mirror under a right-to-left document. */
export const RtlRow: Story = {
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};
