export type Room = { id: string; name: string; players: number; max: number; status: 'waiting' | 'active' }
export type RemotePlayer = { id: string; name: string; x: number; y: number; z: number; yaw: number; role: string }

type Hooks = { joined(room: Room, self: RemotePlayer, players: RemotePlayer[]): void; playerJoined(player: RemotePlayer): void; playerLeft(id: string): void; pose(player: RemotePlayer): void; chat(sender: string, text: string): void; signal(from: string, signal: RTCSessionDescriptionInit | RTCIceCandidateInit): void; status(text: string): void }

export class MultiplayerClient {
  socket: WebSocket | null = null
  room: Room | null = null
  self: RemotePlayer | null = null
  private voiceStream: MediaStream | null = null
  private peers = new Map<string, RTCPeerConnection>()
  private lastPose = 0
  private readonly configPromise: Promise<{ signalingUrl?: string; roomsUrl?: string }>
  private lastOptions: { roomId?: string; create?: boolean; roomName?: string; name: string; role: string } | null = null
  private reconnect = false
  constructor(private readonly hooks: Hooks) {
    this.configPromise = fetch('/multiplayer/bootstrap.json').then(r => r.ok ? r.json() : {}).catch(() => ({}))
  }

  async listRooms(): Promise<Room[]> {
    try {
      const cfg = await this.configPromise
      const url = cfg.roomsUrl || '/api/rooms'
      const res = await fetch(url)
      if (!res.ok) return []
      const data = await res.json()
      return Array.isArray(data.rooms) ? data.rooms : []
    } catch { return [] }
  }

  connect(opts: { roomId?: string; create?: boolean; roomName?: string; name: string; role: string }): void {
    this.disconnect()
    this.lastOptions = opts
    this.reconnect = true
    void this.open(opts)
  }

  private async open(opts: { roomId?: string; create?: boolean; roomName?: string; name: string; role: string }): Promise<void> {
    const cfg = await this.configPromise
    if (!this.reconnect) return
    const fallback = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
    const url = cfg.signalingUrl || fallback
    this.socket = new WebSocket(url)
    this.socket.addEventListener('open', () => this.socket?.send(JSON.stringify({ type: 'join', ...opts })))
    this.socket.addEventListener('message', e => this.receive(e.data))
    this.socket.addEventListener('close', () => {
      this.hooks.status('실제 온라인 연결이 끊겼습니다. 재접속을 시도합니다.')
      if (this.reconnect && this.lastOptions) window.setTimeout(() => void this.open(this.lastOptions!), 1500)
    })
    this.socket.addEventListener('error', () => this.hooks.status('온라인 서버에 연결할 수 없습니다.'))
  }

  disconnect(): void { this.reconnect = false; this.socket?.close(); this.socket = null; this.room = null; this.self = null; for (const p of this.peers.values()) p.close(); this.peers.clear() }
  sendChat(text: string): void { this.send({ type: 'chat', text }) }
  sendPose(x: number, y: number, z: number, yaw: number): void { if (performance.now() - this.lastPose < 80) return; this.lastPose = performance.now(); this.send({ type: 'pose', x, y, z, yaw }) }
  private send(payload: object): void { if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(payload)) }

  async enableVoice(stream: MediaStream): Promise<void> {
    this.voiceStream = stream
    for (const player of this.peers.keys()) await this.offer(player)
    this.hooks.status('음성채팅 신호 연결 중 — 같은 방의 플레이어에게만 전송됩니다.')
  }
  private async offer(id: string): Promise<void> {
    const peer = this.peer(id); if (!peer || !this.voiceStream) return
    for (const track of this.voiceStream.getTracks()) if (!peer.getSenders().some(s => s.track === track)) peer.addTrack(track, this.voiceStream)
    const desc = await peer.createOffer(); await peer.setLocalDescription(desc); this.send({ type: 'signal', to: id, signal: peer.localDescription })
  }
  private peer(id: string): RTCPeerConnection | null {
    let peer = this.peers.get(id); if (peer) return peer
    peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
    peer.onicecandidate = e => { if (e.candidate) this.send({ type: 'signal', to: id, signal: e.candidate }) }
    peer.ontrack = e => { const audio = document.createElement('audio'); audio.autoplay = true; audio.srcObject = e.streams[0]; audio.dataset.voicePeer = id; document.body.append(audio) }
    this.peers.set(id, peer); return peer
  }
  private async receive(raw: string): Promise<void> {
    let msg: any; try { msg = JSON.parse(raw) } catch { return }
    if (msg.type === 'joined') { this.room = msg.room; this.self = msg.self; this.hooks.joined(msg.room, msg.self, msg.players ?? []); return }
    if (msg.type === 'player-joined') { this.hooks.playerJoined(msg.player); if (this.voiceStream) void this.offer(msg.player.id); return }
    if (msg.type === 'player-left') { this.peers.get(msg.id)?.close(); this.peers.delete(msg.id); this.hooks.playerLeft(msg.id); return }
    if (msg.type === 'pose') { if (this.self?.id === msg.player.id) return; this.hooks.pose(msg.player); return }
    if (msg.type === 'chat') { this.hooks.chat(msg.sender, msg.text); return }
    if (msg.type === 'signal') { await this.receiveSignal(msg.from, msg.signal); return }
    if (msg.type === 'error') this.hooks.status(msg.message || '온라인 방 오류')
  }
  private async receiveSignal(from: string, signal: RTCSessionDescriptionInit | RTCIceCandidateInit): Promise<void> {
    const peer = this.peer(from); if (!peer) return
    if ('sdp' in signal && signal.sdp) { await peer.setRemoteDescription(signal); const answer = await peer.createAnswer(); await peer.setLocalDescription(answer); this.send({ type: 'signal', to: from, signal: peer.localDescription }) }
    else if ('candidate' in signal && signal.candidate) await peer.addIceCandidate(signal)
  }
}
