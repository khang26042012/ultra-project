import type { ModelOption } from '@/types/chat';

export const HYDROGEN_HIGH = 'ag/gemini-4-hydrogen-high';
export const HYDROGEN_LOW = 'ag/gemini-4-hydrogen-low';
export const CHAT_MODEL_STORAGE_KEY = 'agrivision-selected-model';

const LEGACY_FLASH = 'ag/gemini-3.8-flash';
const LEGACY_FLASH_HIGH = 'ag/gemini-3.8-flash-high';

export type ChatModelId = typeof HYDROGEN_HIGH | typeof HYDROGEN_LOW;

export const AVAILABLE_MODELS = [
  {
    id: HYDROGEN_HIGH,
    name: 'Gemini 4 Hydrogen High',
    description: 'Suy luận lâm sàng sâu, bóc tách ca bệnh kép (Khuyên dùng)',
    badge: 'Khuyên dùng',
    isDefault: true,
  },
  {
    id: HYDROGEN_LOW,
    name: 'Gemini 4 Hydrogen Low',
    description:
      'AgriVision đã ngừng dùng Gemini 3.8 Flash. Gemini 4 Hydrogen Low là lựa chọn thay thế mới, ưu tiên phản hồi nhanh với mức suy nghĩ thấp.',
    badge: 'Nhanh',
  },
] as const satisfies readonly ModelOption[];

export function normalizeChatModel(value: unknown): ChatModelId {
  return value === HYDROGEN_LOW || value === LEGACY_FLASH ? HYDROGEN_LOW : HYDROGEN_HIGH;
}

export function resolveChatGatewayModel(value: unknown, configuredDefault?: string): string {
  if (normalizeChatModel(value) === HYDROGEN_LOW) return HYDROGEN_LOW;

  const defaultModel = configuredDefault?.trim();
  // Keep existing deployment overrides, except legacy aliases and the Low choice.
  if (defaultModel && defaultModel !== LEGACY_FLASH && defaultModel !== LEGACY_FLASH_HIGH && defaultModel !== HYDROGEN_LOW) {
    return defaultModel;
  }
  return HYDROGEN_HIGH;
}
