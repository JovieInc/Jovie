import type { DetectedLink } from '@/lib/utils/platform-detection';

const detectedLink: DetectedLink = {
  platform: {
    id: 'delta',
    name: 'Delta',
    category: 'social',
    icon: 'delta',
    color: '#000000',
    placeholder: 'https://delta.example/artist',
  },
  normalizedUrl: 'https://delta.example/artist',
  originalUrl: 'https://delta.example/artist',
  suggestedTitle: 'Delta',
  isValid: true,
};

const detectedAlphaLink: DetectedLink = {
  ...detectedLink,
  platform: {
    ...detectedLink.platform,
    id: 'alpha',
    name: 'Alpha',
  },
  normalizedUrl: 'https://alpha.example/newer',
  originalUrl: 'https://alpha.example/newer',
  suggestedTitle: 'Alpha',
};

export const SidebarLinkInput = ({
  onAdd,
  onSaveLink,
}: {
  onAdd: (link: DetectedLink) => void;
  onSaveLink: (link: DetectedLink) => Promise<void>;
}) => (
  <div>
    <button
      type='button'
      onClick={() =>
        void onSaveLink({
          ...detectedLink,
          platform: {
            ...detectedLink.platform,
            id: 'website',
            category: 'websites',
          },
          suggestedTitle: 'Billets',
          normalizedUrl: 'https://tickets.example/',
          originalUrl: 'https://tickets.example',
        })
      }
    >
      Check tickets
    </button>
    <button type='button' onClick={() => onAdd(detectedLink)}>
      Add Delta
    </button>
    <button type='button' onClick={() => onAdd(detectedAlphaLink)}>
      Add Alpha
    </button>
  </div>
);
