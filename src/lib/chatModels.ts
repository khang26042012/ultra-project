import type { ModelOption } from '@/types/chat';

export const HYDROGEN_HIGH = 'ag/gemini-4-hydrogen-high';
export const HYDROGEN_LOW = 'ag/gemini-4-hydrogen-low';
export const HYDROGEN_XHIGH = 'ag/gemini-4-hydrogen-xhigh';
export const HELIUM_LOW = 'ag/gemini-helium-low';
export const HELIUM_HIGH = 'ag/gemini-helium-high';
export const CHAT_MODEL_STORAGE_KEY = 'agrivision-selected-model';

const LEGACY_FLASH = 'ag/gemini-3.8-flash';
const LEGACY_FLASH_HIGH = 'ag/gemini-3.8-flash-high';

export const REASONING_LABELS = {
  low: 'Thấp',
  medium: 'Trung bình',
  high: 'Cao',
  xhigh: 'Tối đa',
  standard: 'Chuẩn',
  thinking: 'Suy nghĩ',
} as const;
export type ChatEffort = keyof typeof REASONING_LABELS;

type ModelVariant = Readonly<{
  id: string;
  effort: ChatEffort;
  suffix?: string;
  description: string;
  badge?: string;
}>;
type ModelFamilyConfig = Readonly<{
  id: string;
  name: string;
  group: 'primary' | 'flash';
  defaultEffort: ChatEffort;
  variants: readonly ModelVariant[];
}>;

// Only exact enabled gateway aliases belong here. Both Settings and the
// composer derive their options from this list; unsupported levels stay hidden.
export const CHAT_MODEL_FAMILIES = [
  {
    id: 'hydrogen',
    name: 'Gemini 4 Hydrogen',
    group: 'primary',
    defaultEffort: 'high',
    variants: [
      {
        id: HYDROGEN_LOW,
        effort: 'low',
        suffix: 'Low',
        description:
          'AgriVision đã ngừng dùng Gemini 3.8 Flash. Gemini 4 Hydrogen Low là lựa chọn thay thế mới, ưu tiên phản hồi nhanh với mức suy nghĩ thấp.',
        badge: 'Nhanh',
      },
      {
        id: HYDROGEN_HIGH,
        effort: 'high',
        suffix: 'High',
        description: 'Suy luận lâm sàng sâu, bóc tách ca bệnh kép (Khuyên dùng)',
        badge: 'Khuyên dùng',
      },
      {
        id: HYDROGEN_XHIGH,
        effort: 'xhigh',
        suffix: 'XHigh',
        description: 'Mức suy nghĩ tối đa của Gemini 4 Hydrogen; có thể cần thêm thời gian.',
        badge: 'Tối đa',
      },
    ],
  },
  {
    id: 'helium',
    name: 'Gemini 4 Helium',
    group: 'primary',
    defaultEffort: 'high',
    variants: [
      { id: HELIUM_LOW, effort: 'low', suffix: 'Low', description: 'Gemini 4 Helium với mức suy nghĩ thấp.', badge: 'Nhanh' },
      { id: HELIUM_HIGH, effort: 'high', suffix: 'High', description: 'Gemini 4 Helium với mức suy nghĩ cao.', badge: 'Sâu' },
    ],
  },
  {
    id: 'flash35lite',
    name: 'Gemini 3.5 Flash Lite',
    group: 'flash',
    defaultEffort: 'standard',
    variants: [
      { id: 'ag/gemini-3.5-flash-lite', effort: 'standard', description: 'Bản Flash Lite, không có mức suy nghĩ riêng trong AgriVision.', badge: 'Flash' },
    ],
  },
  {
    id: 'flash31lite',
    name: 'Gemini 3.1 Flash Lite',
    group: 'flash',
    defaultEffort: 'standard',
    variants: [
      { id: 'ag/gemini-3.1-flash-lite', effort: 'standard', description: 'Bản Flash Lite, không có mức suy nghĩ riêng trong AgriVision.', badge: 'Flash' },
    ],
  },
  {
    id: 'flash3',
    name: 'Gemini 3 Flash',
    group: 'flash',
    defaultEffort: 'standard',
    variants: [
      { id: 'ag/gemini-3-flash', effort: 'standard', description: 'Bản Flash, không có mức suy nghĩ riêng trong AgriVision.', badge: 'Flash' },
    ],
  },
  {
    id: 'flash25',
    name: 'Gemini 2.5 Flash',
    group: 'flash',
    defaultEffort: 'standard',
    variants: [
      { id: 'ag/gemini-2.5-flash', effort: 'standard', description: 'Bản Gemini 2.5 Flash chuẩn.', badge: 'Flash' },
      { id: 'ag/gemini-2.5-flash-thinking', effort: 'thinking', suffix: 'Thinking', description: 'Bản Gemini 2.5 Flash Thinking.', badge: 'Suy nghĩ' },
    ],
  },
] as const satisfies readonly ModelFamilyConfig[];

export type ChatModelFamily = (typeof CHAT_MODEL_FAMILIES)[number];
export type ChatModelId = ChatModelFamily['variants'][number]['id'];

const getVariant = (value: unknown): { family: ChatModelFamily; variant: ChatModelFamily['variants'][number] } | undefined => {
  for (const family of CHAT_MODEL_FAMILIES) {
    const variant = family.variants.find((entry) => entry.id === value);
    if (variant) return { family, variant };
  }
};

const serialModels: ModelOption[] = CHAT_MODEL_FAMILIES.flatMap((family: ChatModelFamily) =>
  [...family.variants].map((variant: ModelVariant) => ({
    id: variant.id,
    name: variant.suffix ? `${family.name} ${variant.suffix}` : family.name,
    description: variant.description,
    badge: variant.badge,
    isDefault: variant.id === HYDROGEN_HIGH,
  }))
);
export const AVAILABLE_MODELS: readonly ModelOption[] = [
  ...serialModels.filter((entry) => entry.isDefault),
  ...serialModels.filter((entry) => !entry.isDefault),
];

export function normalizeChatModel(value: unknown): ChatModelId {
  if (value === LEGACY_FLASH) return HYDROGEN_LOW;
  if (value === LEGACY_FLASH_HIGH) return HYDROGEN_HIGH;
  return getVariant(value)?.variant.id ?? HYDROGEN_HIGH;
}

export function getChatModelSelection(value: unknown) {
  return (getVariant(normalizeChatModel(value)) ?? getVariant(HYDROGEN_HIGH))!;
}

export function chatModelForFamily(family: ChatModelFamily, effort: ChatEffort): ChatModelId {
  return (
    family.variants.find((variant: ModelVariant) => variant.effort === effort) ??
    family.variants.find((variant: ModelVariant) => variant.effort === family.defaultEffort) ??
    family.variants[0]
  ).id;
}

export function resolveChatGatewayModel(value: unknown, configuredDefault?: string): string {
  if (getVariant(value) || value === LEGACY_FLASH || value === LEGACY_FLASH_HIGH) {
    return normalizeChatModel(value);
  }

  // Deployment defaults still apply for requests without an explicit known model.
  const defaultModel = configuredDefault?.trim();
  if (defaultModel && defaultModel !== LEGACY_FLASH && defaultModel !== LEGACY_FLASH_HIGH && defaultModel !== HYDROGEN_LOW) {
    return defaultModel;
  }
  return HYDROGEN_HIGH;
}
