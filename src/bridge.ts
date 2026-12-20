import { IPC } from '@shared/ipc'
import type {
  AppConfig,
  AppPreferences,
  CapturePayload,
  ChatSession,
  LegacyImportResult,
  ListModelsInput,
  ProviderProfileInput,
  RemoveResult,
  ReplayRequest,
  SelectionPayload,
  SendRequest,
  SessionSummary,
  StreamEvent,
  TestConnectionResult,
  WindowMode,
} from '@shared/types'

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { SelectionPillInit, ScreenshotOverlayInit, ScreenshotCropCommit, Jelly, Anchor } from '@shared/types'
const call = (channel: string, ...args: unknown[]): Promise<any> => invoke('dispatch', { channel, args })
function subscribe<T>(channel: string, cb: (v: T) => void) {
  let live = true
  const p = listen<T>(channel, (e) => {
    if (live) cb(e.payload)
  }).then((off) => {
    if (live && channel.endsWith(':init')) void call('ready')
    return off
  })
  return () => {
    live = false
    void p.then((off) => off())
  }
}
export const aiaOrb = {
  ready: () => call('aia:orb-ready'),
  beginOrbDrag: (source: 'orb' | 'capsule', held = false) => invoke('begin_orb_drag', { source, held }),
  open: () => invoke('orb_click_open'),
  menu: () => invoke('show_orb_menu'),
}
export const aiaApi = {
  ...aiaOrb,
  updateHitRect: (payload: unknown) => invoke('update_hit_rect', { payload }),
  onExpandInPlace: (cb: () => void) => subscribe<void>('aia:expand-in-place', cb),
  onJelly: (cb: (v: Jelly) => void) => subscribe('aia:jelly-open', cb),
  onDock: (cb: (v: string) => void) => subscribe('aia:dock-mode', cb),
  dockFrame: (progress: number) => invoke<boolean>('dock_frame', { progress }),
  dockToBottom: () => invoke('dock_to_bottom'),
  startHeaderDrag: () => invoke('start_header_drag'),
  collapseToOrb: (anchor: Anchor) => invoke('collapse_to_orb', { anchor }),

  prepareOrb: () => call('aia:prepare-orb'),
  finishHandoff: (mode: string) => call('aia:finish-handoff', mode),
  prepareCover: (entering: boolean): Promise<boolean> => call('aia:prepare-cover', entering),
  releaseCover: () => call('aia:release-cover'),
  screenOrigin: (): Promise<Anchor> => call('aia:screen-origin'),
  windowMode: (mode: WindowMode): Promise<void> => call(IPC.windowMode, mode),
  onWindowState: (cb: (mode: WindowMode) => void) => subscribe<WindowMode>(IPC.windowState, cb),
  setPassthrough: (ignore: boolean): Promise<void> => call(IPC.setPassthrough, ignore),
  setAlwaysOnTop: (pinned: boolean): Promise<boolean> => call(IPC.setAlwaysOnTop, pinned),
  memoryMode: (low: boolean): Promise<void> => call('aia:memory-mode', low),
  warmup: (): Promise<void> => call(IPC.warmup),
  onCollapse: (cb: () => void) => subscribe<void>(IPC.collapse, cb),
  onReveal: (cb: () => void) => subscribe<void>(IPC.reveal, cb),
  onSelection: (cb: (payload: SelectionPayload) => void) => subscribe<SelectionPayload>(IPC.selection, cb),
  onCapture: (cb: (payload: CapturePayload) => void) => subscribe<CapturePayload>(IPC.capture, cb),
  onMaintenanceCheck: (cb: (nonce: string) => void) => subscribe<string>(IPC.maintenanceCheck, cb),
  confirmMaintenance: (nonce: string, safe: boolean): Promise<void> => call(IPC.confirmMaintenance, nonce, safe),

  listSessions: (query?: string): Promise<SessionSummary[]> => call(IPC.listSessions, query),
  loadSession: (id: string): Promise<ChatSession | null> => call(IPC.loadSession, id),
  renameSession: (id: string, title: string): Promise<SessionSummary> => call(IPC.renameSession, id, title),
  pinSession: (id: string, pinned: boolean): Promise<SessionSummary> => call(IPC.pinSession, id, pinned),
  removeSession: (id: string): Promise<RemoveResult> => call(IPC.removeSession, id),
  undoRemove: (token: string): Promise<SessionSummary | null> => call(IPC.undoRemove, token),

  getConfig: (): Promise<AppConfig> => call(IPC.getConfig),
  saveProfile: (input: ProviderProfileInput): Promise<AppConfig> => call(IPC.saveProfile, input),
  deleteProfile: (profileId: string): Promise<AppConfig> => call(IPC.deleteProfile, profileId),
  selectProfile: (profileId: string, modelOverride?: string): Promise<AppConfig> =>
    call(IPC.selectProfile, profileId, modelOverride),
  savePreferences: (input: Partial<AppPreferences>): Promise<AppConfig> => call(IPC.savePreferences, input),
  saveSearchKey: (input: { searchApiKey?: string; clearSearchKey?: boolean }): Promise<AppConfig> =>
    call(IPC.saveSearchKey, input),
  listModels: (input: ListModelsInput): Promise<string[]> => call(IPC.listModels, input),
  testConnection: (input: ListModelsInput): Promise<TestConnectionResult> => call(IPC.testConnection, input),
  importLegacy: (): Promise<LegacyImportResult> => call(IPC.importLegacy),

  send: (input: SendRequest): Promise<SessionSummary> => call(IPC.send, input),
  replay: (input: ReplayRequest): Promise<SessionSummary> => call(IPC.replay, input),
  stop: (requestId: string): Promise<void> => call(IPC.stop, requestId),
  copyText: (text: string): Promise<void> => call(IPC.copyText, text),
  openExternal: (url: string): Promise<void> => call(IPC.openExternal, url),
  onStream: (cb: (event: StreamEvent) => void) => subscribe<StreamEvent>(IPC.stream, cb),
}

export const aiaPillApi = {
  onInit: (cb: (v: SelectionPillInit) => void) => subscribe('aia-pill:init', cb),
  choose: (id: string) => call('aia-pill:choose', id),
  dismiss: () => call('aia-pill:dismiss'),
}
export const aiaCaptureApi = {
  onInit: (cb: (v: ScreenshotOverlayInit) => void) => subscribe('aia-capture:init', cb),
  commit: (v: ScreenshotCropCommit) => call('aia-capture:commit', v),
  cancel: () => call('aia-capture:cancel'),
}
Object.assign(window, { aia: aiaApi, aiaPill: aiaPillApi, aiaCapture: aiaCaptureApi, aiaOrb })
