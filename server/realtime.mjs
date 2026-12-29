import { randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'

const PROTOCOL = 'wardzero-mp-v1'
const rooms = new Map()
const sockets = new Map()

function clean(value, max = 32) { return String(value ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max) }
function roomSummary(room) { return { id: room.id, name: room.name, players: room.players.size, max: room.max, status: room.players.size ? 'active' : 'waiting' } }
function send(ws, message) { if (ws.readyState === 1) ws.send(JSON.stringify(message)) }
function broadcast(room, message, except) { for (const ws of room.players.values()) if (ws !== except) send(ws, message) }
function leave(ws) {
  const session = sockets.get(ws); if (!session) return
  const room = rooms.get(session.roomId)
  room?.players.delete(session.id); sockets.delete(ws)
  if (room) { broadcast(room, { type: 'player-left', id: session.id }); if (!room.players.size) rooms.delete(room.id) }
}
function join(ws, raw) {
  const name = clean(raw.name, 24) || '생존자'
  let room = rooms.get(clean(raw.roomId, 48))
  if (!room && raw.create) {
    room = { id: `room-${randomUUID().slice(0, 8)}`, name: clean(raw.roomName, 28) || '제0병동 실제 수색방', max: Math.max(2, Math.min(5, Number(raw.max) || 5)), players: new Map() }
    rooms.set(room.id, room)
  }
  if (!room) return send(ws, { type: 'error', code: 'room_not_found', message: '실제 방을 찾을 수 없습니다.' })
  if (room.players.size >= room.max) return send(ws, { type: 'error', code: 'room_full', message: '방 인원이 가득 찼습니다.' })
  const id = randomUUID().slice(0, 12)
  const player = { id, name, x: 0, y: 0, z: 0, yaw: 0, role: raw.role === 'tagger' ? 'tagger' : 'survivor' }
  room.players.set(id, ws); sockets.set(ws, { id, roomId: room.id, player })
  send(ws, { type: 'joined', protocol: PROTOCOL, self: player, room: roomSummary(room), players: [...room.players.keys()].map(pid => sockets.get(room.players.get(pid))?.player).filter(Boolean) })
  broadcast(room, { type: 'player-joined', player }, ws)
}
export function listRooms() { return [...rooms.values()].map(roomSummary) }
export function attachRealtime(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 })
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://localhost').pathname !== '/ws') return socket.destroy()
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req))
  })
  wss.on('connection', ws => {
    ws.on('message', data => {
      let raw; try { raw = JSON.parse(data.toString()) } catch { return send(ws, { type: 'error', code: 'bad_json' }) }
      if (!raw || typeof raw.type !== 'string') return
      if (raw.type === 'join') return join(ws, raw)
      const session = sockets.get(ws); const room = session && rooms.get(session.roomId)
      if (!session || !room) return send(ws, { type: 'error', code: 'not_joined' })
      if (raw.type === 'pose') {
        session.player.x = Math.max(-80, Math.min(80, Number(raw.x) || 0)); session.player.y = Math.max(-4, Math.min(20, Number(raw.y) || 0)); session.player.z = Math.max(-80, Math.min(80, Number(raw.z) || 0)); session.player.yaw = Number(raw.yaw) || 0
        broadcast(room, { type: 'pose', player: session.player }, ws)
      } else if (raw.type === 'chat') {
        const text = clean(raw.text, 120); if (text) broadcast(room, { type: 'chat', sender: session.player.name, text }, null)
      } else if (raw.type === 'signal') {
        const target = [...sockets.entries()].find(([peer, s]) => s.id === clean(raw.to, 24) && s.roomId === session.roomId)?.[0]
        if (target) send(target, { type: 'signal', from: session.id, signal: raw.signal })
      } else if (raw.type === 'ping') send(ws, { type: 'pong' })
    })
    ws.on('close', () => leave(ws))
    ws.on('error', () => leave(ws))
  })
  return wss
}
