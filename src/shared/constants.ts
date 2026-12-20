import type { ProviderPreset, SelectionActionItem, WindowMode } from './types'

export const APP_ID = 'com.aia.desktop.studio'
export const APP_TITLE = '素问'
export const DEFAULT_BASE_URL = 'https://api.deepseek.com'
export const DEFAULT_MODEL = 'deepseek-chat'
export const DEFAULT_PROFILE_ID = 'deepseek-official'

export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export const MAX_IMAGES = 4
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024
export const MAX_TOTAL_IMAGE_BYTES = 16 * 1024 * 1024

export const DEFAULT_WINDOW_SIZES: Record<WindowMode, { width: number; height: number }> = {
  compact: { width: 388, height: 70 },
  preview: { width: 412, height: 136 },
  expanded: { width: 476, height: 588 },
  wide: { width: 648, height: 640 }
}

export const STAGE_WINDOW_SIZE = { width: 648, height: 640 }

export const MIN_EXPANDED_SIZE = { width: 440, height: 480 }

export const DEFAULT_SELECTION_ACTIONS: SelectionActionItem[] = [
  {
    id: 'ask',
    label: '随心问',
    prompt: '',
    kind: 'ask',
    autoSend: false
  },
  {
    id: 'explain',
    label: '讲懂',
    prompt: '请解释这段选区在说什么，再从关键概念和底层直觉逐步讲清楚，必要时给一个直观小例子。',
    kind: 'explain',
    autoSend: true
  },
  {
    id: 'translate',
    label: '翻译',
    prompt: '',
    kind: 'translate',
    autoSend: true
  },
  {
    id: 'summarize',
    label: '提炼要点',
    prompt: '请用结构化要点提炼这段选区的核心结论、关键依据和可执行的注意事项，尽量精炼清晰。',
    kind: 'custom',
    autoSend: true
  }
]

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek-official',
    name: 'DeepSeek 官方',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    supportsImages: false,
    supportsThinking: true,
    favoriteModels: ['deepseek-chat', 'deepseek-reasoner']
  },
  {
    id: 'openai-official',
    name: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    supportsImages: true,
    supportsThinking: true,
    favoriteModels: ['gpt-4.1', 'gpt-4o', 'o4-mini']
  },
  {
    id: 'anthropic-official',
    name: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-5',
    supportsImages: true,
    supportsThinking: true,
    favoriteModels: ['claude-sonnet-4-5', 'claude-opus-4-1']
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4',
    supportsImages: true,
    supportsThinking: true,
    favoriteModels: ['anthropic/claude-sonnet-4', 'google/gemini-2.5-pro', 'deepseek/deepseek-r1']
  },
  {
    id: 'ollama-local',
    name: 'Ollama 本地',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:14b',
    supportsImages: false,
    supportsThinking: false,
    favoriteModels: ['qwen2.5:14b', 'deepseek-r1:14b']
  }
]

export const STARTER_PROMPTS = [
  {
    title: '数学推导',
    prompt: '推导傅里叶变换的时移与卷积性质，并用直观的物理意义解释为什么时域卷积对应频域相乘。'
  },
  {
    title: '代码解析',
    prompt: '给我一个 TypeScript 异步并发限流器实现（带清晰类型和错误处理），并分析时间复杂度。'
  },
  {
    title: '文字润色',
    prompt: '帮我把下面这段技术说明润色得更克制、专业且有逻辑层次：\n'
  }
] as const
