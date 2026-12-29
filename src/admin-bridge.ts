export type AdminDebugState = {
  roomBypass: boolean
  fly: boolean
  noclip: boolean
  reveal: boolean
  outOfBounds: boolean
}

export type AdminEvent =
  | { type: 'fake-sponsor'; name: string; amount: number; message: string; target: string }
  | { type: 'fake-video'; name: string; amount: number; message: string; videoUrl: string; target: string }
  | { type: 'debug-state'; state: AdminDebugState }

const STORAGE_KEY = 'wardzero-admin-event-v1'
const CHANNEL_NAME = 'wardzero-admin-v1'

export const DEFAULT_ADMIN_STATE: AdminDebugState = {
  roomBypass: false,
  fly: false,
  noclip: false,
  reveal: false,
  outOfBounds: false,
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max)
}

export function normalizeAdminEvent(input: unknown): AdminEvent | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  const target = cleanText(raw.target, 24) || '전체 플레이어'
  if (raw.type === 'debug-state') {
    const s = raw.state && typeof raw.state === 'object' ? (raw.state as Record<string, unknown>) : {}
    return {
      type: 'debug-state',
      state: {
        roomBypass: Boolean(s.roomBypass),
        fly: Boolean(s.fly),
        noclip: Boolean(s.noclip),
        reveal: Boolean(s.reveal),
        outOfBounds: Boolean(s.outOfBounds),
      },
    }
  }
  const name = cleanText(raw.name, 24) || '관리자 테스트'
  const message = cleanText(raw.message, 120) || '제0병동 테스트 이벤트입니다.'
  const amount = Math.max(0, Math.min(999999999, Math.round(Number(raw.amount) || 0)))
  if (raw.type === 'fake-sponsor') return { type: 'fake-sponsor', name, amount, message, target }
  if (raw.type === 'fake-video') {
    const videoUrl = cleanText(raw.videoUrl, 300)
    if (!/^https?:\/\//i.test(videoUrl)) return null
    return { type: 'fake-video', name, amount, message, videoUrl, target }
  }
  return null
}

export function createAdminBridge(onEvent: (event: AdminEvent) => void): () => void {
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null
  const receive = (raw: unknown) => {
    const event = normalizeAdminEvent(raw)
    if (event) onEvent(event)
  }
  const onMessage = (e: MessageEvent) => receive(e.data)
  channel?.addEventListener('message', onMessage)
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return
    try { receive(JSON.parse(e.newValue)) } catch { /* malformed test event is ignored */ }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    channel?.removeEventListener('message', onMessage)
    channel?.close()
    window.removeEventListener('storage', onStorage)
  }
}

export function publishAdminEvent(event: AdminEvent): void {
  const valid = normalizeAdminEvent(event)
  if (!valid) return
  if (typeof BroadcastChannel !== 'undefined') new BroadcastChannel(CHANNEL_NAME).postMessage(valid)
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...valid, nonce: crypto.randomUUID() })) } catch { /* storage is optional */ }
}
