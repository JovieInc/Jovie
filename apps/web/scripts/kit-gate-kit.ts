/** Kit and shot list for the kit engine gate run (JOV-17678). */
import type { KitElementInput } from '@/lib/kits/schema';

const LIVE_ROOM =
  'Bubblegum Factory Live Room: seamless curved white acoustic walls, suspended white sound panels from the ceiling, soft LED backlighting, rounded architectural corners, polished white floor, a white grand piano; the only accent is vivid bubblegum hot pink (#FF69B4) used extremely sparingly';

export type RefDef = {
  id: string;
  kind: KitElementInput['kind'];
  name: string;
  spec: string;
  prompts: string[];
};

const identity = (who: string, top: string) => [
  `Studio identity reference photo, front view head and shoulders, neutral light grey seamless background, soft even light. ${who} ${top}. No text, no jewelry unless described.`,
  `Studio identity reference photo, three-quarter view head and shoulders, neutral light grey seamless background, soft even light. ${who} ${top}. No text, no jewelry unless described.`,
];

export const MODELS: RefDef[] = [
  {
    id: 'model-c02',
    kind: 'model',
    name: 'C02',
    spec: 'woman, 27, 175 cm, lean athletic; hair: black, short sculpted natural cut; eyes: deep brown, wide-set; face: heart-shaped, high cheekbones, full lips; luminous deep brown skin, long neck; presence: assured, composed',
    prompts: identity(
      'Woman, 27, luminous deep brown skin, black short sculpted natural haircut, deep brown wide-set eyes, heart-shaped face, high cheekbones, full lips, long neck, assured composed expression.',
      'Plain black crew-neck top'
    ),
  },
  {
    id: 'model-c03',
    kind: 'model',
    name: 'C03',
    spec: 'woman, 26, 170 cm, fit athletic; hair: dark brown, long glossy waves past shoulders; eyes: warm brown; face: soft oval, full lips, wide smile; warm olive-tan skin, sunny approachable smile',
    prompts: identity(
      'Woman, 26, warm olive-tan skin, dark brown long glossy waves past the shoulders, warm brown eyes, soft oval face, full lips, wide sunny smile.',
      'Plain black crew-neck top'
    ),
  },
  {
    id: 'model-c06',
    kind: 'model',
    name: 'C06',
    spec: "woman, 28, 171 cm, lean athletic; hair: sandy blonde shag with curtain bangs; eyes: sea green; face: oval, wide defined cupid's bow, medium lips, strong cheekbones; sun-kissed glow, direct open smile",
    prompts: identity(
      "Woman, 28, sun-kissed glow, sandy blonde shag haircut with curtain bangs, sea green eyes, oval face, wide defined cupid's bow, medium lips, strong cheekbones, direct open smile.",
      'Plain black crew-neck top'
    ),
  },
  {
    id: 'model-c10',
    kind: 'model',
    name: 'C10',
    spec: 'man, 27, 188 cm, lean athletic, broad shoulders; hair: black, close-cropped with sharp lineup; eyes: dark brown; face: strong jaw, bright wide smile; thin silver chain, performer charisma',
    prompts: identity(
      'Man, 27, black close-cropped hair with a sharp lineup, dark brown eyes, strong jaw, bright wide smile, broad shoulders, thin silver chain necklace, performer charisma.',
      'Plain black crew-neck T-shirt'
    ),
  },
];

export const OUTFITS: RefDef[] = [
  {
    id: 'outfit-c02-ivory-suit',
    kind: 'outfit',
    name: 'Ivory suit',
    spec: 'oversized ivory wool suit, wide-leg trousers, cream silk shell top',
    prompts: [
      'Product flat-lay photo on a pale grey surface: oversized ivory wool suit jacket, matching wide-leg trousers and a cream silk shell top. Even soft light, no people, no text.',
    ],
  },
  {
    id: 'outfit-c03-black-knit',
    kind: 'outfit',
    name: 'Black knit set',
    spec: 'fitted black ribbed knit top with long sleeves and high-waisted black tailored trousers',
    prompts: [
      'Product flat-lay photo on a pale grey surface: fitted black ribbed long-sleeve knit top and high-waisted black tailored trousers. Even soft light, no people, no text.',
    ],
  },
  {
    id: 'outfit-c06-denim-tee',
    kind: 'outfit',
    name: 'Denim and white tee',
    spec: 'washed mid-blue straight-leg jeans, heavyweight white T-shirt, worn tan suede jacket',
    prompts: [
      'Product flat-lay photo on a pale grey surface: washed mid-blue straight-leg jeans, heavyweight plain white T-shirt and a worn tan suede jacket. Even soft light, no people, no text.',
    ],
  },
  {
    id: 'outfit-c10-black-tech',
    kind: 'outfit',
    name: 'Black tracksuit',
    spec: 'clean black technical track jacket zipped half open over a white tank, matching black tapered track pants',
    prompts: [
      'Product flat-lay photo on a pale grey surface: clean plain black technical track jacket, white tank top and matching black tapered track pants. No logos. Even soft light, no people, no text.',
    ],
  },
];

export const PROPS: RefDef[] = [
  {
    id: 'prop-wireless-mic',
    kind: 'prop',
    name: 'Wireless mic',
    spec: 'cordless matte white handheld vocal microphone with a silver grille',
    prompts: [
      'Product photo of a cordless matte white handheld vocal microphone with a silver mesh grille, plain light grey background, no cable, no text, no logo.',
    ],
  },
  {
    id: 'prop-acoustic-guitar',
    kind: 'prop',
    name: 'Acoustic guitar',
    spec: 'natural spruce-top acoustic guitar with a dark rosewood neck',
    prompts: [
      'Product photo of a natural spruce-top acoustic guitar with a dark rosewood neck, plain light grey background, no strap, no text, no logo.',
    ],
  },
  {
    id: 'prop-tambourine',
    kind: 'prop',
    name: 'Tambourine',
    spec: 'white wooden-frame tambourine with silver jingles, no head',
    prompts: [
      'Product photo of a white wooden-frame tambourine with silver jingles and no drum head, plain light grey background, no text, no logo.',
    ],
  },
];

export const LOCATION: RefDef = {
  id: 'location-bgf-live-room',
  kind: 'location',
  name: 'Bubblegum Factory Live Room',
  spec: LIVE_ROOM,
  prompts: [
    'Create a photorealistic all-white futuristic live recording room inside The Bubblegum Factory. Seamless curved white acoustic walls, suspended white sound panels hanging from the ceiling, soft LED backlighting, rounded architectural corners, a polished white floor, a white grand piano. The only accent color is vivid bubblegum hot pink, used extremely sparingly on one small studio marker. Camera: 24mm architectural interior shot, cinematic realism, high-end editorial lighting, no people, no readable text, no cables.',
    'Photorealistic all-white futuristic live recording room inside The Bubblegum Factory, eye-level 50mm view toward a curved white acoustic wall with suspended white sound panels above, soft LED backlighting, polished white floor, the edge of a white grand piano. One tiny bubblegum hot pink marker. No people, no readable text, no cables.',
  ],
};

export const SHOTS: Array<{
  model: string;
  outfit: string;
  props: string[];
  activity: string;
}> = [
  {
    model: 'model-c02',
    outfit: 'outfit-c02-ivory-suit',
    props: ['prop-wireless-mic'],
    activity:
      'sings into the microphone with eyes closed, free hand raised, three-quarter body framing',
  },
  {
    model: 'model-c02',
    outfit: 'outfit-c02-ivory-suit',
    props: ['prop-wireless-mic'],
    activity:
      'leans against the grand piano holding the microphone at her side, looking straight into camera',
  },
  {
    model: 'model-c02',
    outfit: 'outfit-c02-ivory-suit',
    props: ['prop-tambourine'],
    activity:
      'mid-step, striking the tambourine against her hip, laughing, full body',
  },
  {
    model: 'model-c02',
    outfit: 'outfit-c02-ivory-suit',
    props: ['prop-wireless-mic'],
    activity:
      'sits on the piano bench facing camera, microphone resting in both hands, calm direct gaze, waist-up',
  },
  {
    model: 'model-c02',
    outfit: 'outfit-c02-ivory-suit',
    props: ['prop-wireless-mic'],
    activity:
      'stands centre frame, chin lifted, microphone held low, wide shot with lots of empty wall around her',
  },
  {
    model: 'model-c03',
    outfit: 'outfit-c03-black-knit',
    props: ['prop-wireless-mic'],
    activity:
      'belts a high note into the microphone, head tilted back, joyful, waist-up',
  },
  {
    model: 'model-c03',
    outfit: 'outfit-c03-black-knit',
    props: ['prop-acoustic-guitar'],
    activity:
      'sits on the edge of the piano bench strumming the guitar, smiling at camera',
  },
  {
    model: 'model-c03',
    outfit: 'outfit-c03-black-knit',
    props: ['prop-wireless-mic'],
    activity: 'spins mid-turn with the microphone, hair in motion, full body',
  },
  {
    model: 'model-c03',
    outfit: 'outfit-c03-black-knit',
    props: ['prop-tambourine'],
    activity:
      'holds the tambourine overhead, wide sunny smile, three-quarter body',
  },
  {
    model: 'model-c03',
    outfit: 'outfit-c03-black-knit',
    props: ['prop-acoustic-guitar'],
    activity:
      'stands with the guitar slung low, both hands on the strings, looking off to the side, wide shot',
  },
  {
    model: 'model-c06',
    outfit: 'outfit-c06-denim-tee',
    props: ['prop-acoustic-guitar'],
    activity:
      'plays the guitar standing, one foot forward, open smile at camera, three-quarter body',
  },
  {
    model: 'model-c06',
    outfit: 'outfit-c06-denim-tee',
    props: ['prop-acoustic-guitar'],
    activity:
      'sits cross-legged on the floor tuning the guitar, glancing up at camera',
  },
  {
    model: 'model-c06',
    outfit: 'outfit-c06-denim-tee',
    props: ['prop-wireless-mic'],
    activity:
      'sings into the microphone with a relaxed grin, free hand in jacket pocket, waist-up',
  },
  {
    model: 'model-c06',
    outfit: 'outfit-c06-denim-tee',
    props: ['prop-tambourine'],
    activity:
      'leans on the grand piano tapping the tambourine, laughing, three-quarter body',
  },
  {
    model: 'model-c06',
    outfit: 'outfit-c06-denim-tee',
    props: ['prop-acoustic-guitar'],
    activity:
      'walks toward camera carrying the guitar by its neck, confident stride, full body',
  },
  {
    model: 'model-c10',
    outfit: 'outfit-c10-black-tech',
    props: ['prop-wireless-mic'],
    activity:
      'performs into the microphone mid-bar, free arm stretched out, bright wide smile, waist-up',
  },
  {
    model: 'model-c10',
    outfit: 'outfit-c10-black-tech',
    props: ['prop-wireless-mic'],
    activity:
      'jumps with knees tucked, microphone held high, full body, frozen motion',
  },
  {
    model: 'model-c10',
    outfit: 'outfit-c10-black-tech',
    props: ['prop-wireless-mic'],
    activity:
      'sits on the piano bench backwards, forearms on knees, microphone in hand, grinning at camera',
  },
  {
    model: 'model-c10',
    outfit: 'outfit-c10-black-tech',
    props: ['prop-tambourine'],
    activity:
      'dances mid-move striking the tambourine, three-quarter body, joyful',
  },
  {
    model: 'model-c10',
    outfit: 'outfit-c10-black-tech',
    props: ['prop-wireless-mic'],
    activity:
      'stands still centre frame, microphone at his chest, calm confident gaze, wide shot',
  },
];
