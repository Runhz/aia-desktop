export type ThemeMode = 'light' | 'dark' | 'system'
export type CodeThemeMode = 'paper' | 'dark'
export type ThinkingLevel = 'off' | 'low' | 'high'
export type TranslateStyle = 'standard' | 'academic'
export type WindowMode = 'compact' | 'preview' | 'expanded' | 'wide'
export type ProviderProtocol = 'openai' | 'anthropic'

export interface ProviderProfile {
  id: string
  name: string
  protocol: ProviderProtocol
  baseUrl: string
  model: string
  supportsImages: boolean
  supportsThinking: boolean
  favoriteModels: string[]
  hasKey: boolean
}

export interface ProviderProfileInput {
  id?: string
  name: string
  protocol: ProviderProtocol
  baseUrl: string
  model: string
  apiKey?: string
  clearKey?: boolean
  supportsImages: boolean
  supportsThinking: boolean
  favoriteModels?: string[]
}

export interface SelectionActionItem {
  id: string
  label: string
  prompt: string
  kind: 'ask' | 'explain' | 'translate' | 'custom'
  autoSend: boolean
}

export interface AppPreferences {
  theme: ThemeMode
  codeTheme: CodeThemeMode
  thinkingLevel: ThinkingLevel
  translateStyle: TranslateStyle
  orbAlwaysOnTop: boolean
  fastTranslateRef: boolean
  reducedMotionOverride: boolean
  selectionActions: SelectionActionItem[]
}

export interface AppConfig {
  activeProfileId: string
  profiles: ProviderProfile[]
  theme: ThemeMode
  codeTheme: CodeThemeMode
  thinkingLevel: ThinkingLevel
  translateStyle: TranslateStyle
  orbAlwaysOnTop: boolean
  fastTranslateRef: boolean
  reducedMotionOverride: boolean
  hasSearchKey: boolean
  hasSeparateSearchKey: boolean
  selectionActions: SelectionActionItem[]
  hasLegacyTrialData: boolean
}

export interface MessageImage {
  name: string
  mimeType: string
  dataUrl: string
}

export interface SelectionPayload {
  text: string
  action: 'ask' | 'explain' | 'translate' | 'custom'
  label?: string
  prompt?: string
  autoSend?: boolean
}

export interface CapturePayload {
  image: MessageImage
  action: 'ask' | 'translate'
}

export interface ScreenshotOverlayInit {
  dataUrl: string
  width: number
  height: number
  theme: ThemeMode
}

export interface ScreenshotCropCommit {
  action: 'ask' | 'translate'
  rect: { x: number; y: number; width: number; height: number }
}

export interface CitationSource {
  title: string
  url: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  reasoning?: string
  reasoningDurationMs?: number
  images?: MessageImage[]
  selection?: SelectionPayload
  translateStyle?: TranslateStyle
  fastTranslation?: string
  sources?: CitationSource[]
  status?: 'done' | 'stopped' | 'error'
  error?: string
  localKey?: string
  createdAt?: number
  model?: string
}

export interface ChatSession {
  id: string
  title: string
  kind: 'chat' | 'ask' | 'explain' | 'translate' | 'custom'
  updatedAt: number
  pinned?: boolean
  messages: ChatMessage[]
}

export interface SessionSummary {
  id: string
  title: string
  updatedAt: number
  kind: 'chat' | 'ask' | 'explain' | 'translate' | 'custom'
  pinned?: boolean
}

export interface StreamEvent {
  requestId: string
  sessionId: string
  messageId: string
  type: 'status' | 'delta' | 'done' | 'stopped' | 'error'
  stage?: 'searching' | 'thinking' | 'answering'
  text?: string
  reasoning?: string
  reasoningDurationMs?: number
  translateStyle?: TranslateStyle
  fastTranslation?: string
  sources?: CitationSource[]
  model?: string
}

export interface SendRequest {
  id?: string
  requestId: string
  text: string
  images?: MessageImage[]
  selection?: SelectionPayload
  useOfficialSearch?: boolean
  thinkingLevel?: ThinkingLevel
  translateStyle?: TranslateStyle
}

export interface ReplayRequest {
  id: string
  requestId: string
  action: 'regenerate' | 'retry' | 'edit'
  messageId?: string
  text?: string
  useOfficialSearch?: boolean
  thinkingLevel?: ThinkingLevel
  translateStyle?: TranslateStyle
}

export interface ListModelsInput {
  profileId?: string
  protocol?: ProviderProtocol
  baseUrl: string
  apiKey?: string
}

export interface TestConnectionResult {
  ok: boolean
  latencyMs: number
  modelsCount: number
  message: string
}

export interface LegacyImportResult {
  importedSessions: number
  skippedSessions: number
  importedProvider: boolean
  importedSearchKey: boolean
  importedPlacement: boolean
}

export interface RemoveResult {
  token: string
  expiresAt: number
}

export interface PlacementState {
  locked: boolean
  custom?: { x: number; y: number }
}

export interface WindowSizeRecord {
  expanded?: { width: number; height: number }
  wide?: { width: number; height: number }
}

export interface ProviderPreset {
  id: string
  name: string
  protocol: ProviderProtocol
  baseUrl: string
  defaultModel: string
  supportsImages: boolean
  supportsThinking: boolean
  favoriteModels: string[]
}

export interface SelectionPillInit {
  text: string
  actions: SelectionActionItem[]
  theme: ThemeMode
}

export type Jelly={originX:number;originY:number;detached:boolean}
export type Anchor={x:number;y:number}
