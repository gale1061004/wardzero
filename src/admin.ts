import './styles/main.css'
import { DEFAULT_ADMIN_STATE, publishAdminEvent, type AdminDebugState } from './admin-bridge'

const app = document.querySelector<HTMLElement>('#ui')!
let state: AdminDebugState = { ...DEFAULT_ADMIN_STATE }

function text(v: unknown, max: number): string {
  return String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max)
}

function render(): void {
  app.innerHTML = `
    <main class="admin-shell">
      <header class="admin-header"><div><p class="admin-kicker">WARD ZERO / 테스트 전용</p><h1>관리자 시뮬레이션 콘솔</h1><p>실제 결제·후원·동영상 재생·서버 권한과 연결되지 않습니다.</p></div><a href="/" class="admin-exit">게임으로 돌아가기</a></header>
      <section class="admin-grid">
        <form class="admin-card" data-form="sponsor"><div class="admin-card-head"><span>가짜 후원 알림</span><b>TEST</b></div>
          <label>후원자 이름<input name="name" maxlength="24" placeholder="예: 익명의 관찰자" required></label>
          <label>금액<input name="amount" type="number" min="0" max="999999999" value="10000"></label>
          <label>메시지<textarea name="message" maxlength="120" placeholder="병동 안에 누가 있죠?"></textarea></label>
          <label>표시 대상<input name="target" maxlength="24" value="전체 플레이어"></label>
          <button class="admin-btn admin-primary">테스트 후원 보내기</button>
        </form>
        <form class="admin-card" data-form="video"><div class="admin-card-head"><span>가짜 영상 후원</span><b>LINK ONLY</b></div>
          <label>후원자 이름<input name="name" maxlength="24" placeholder="예: 새벽 시청자" required></label>
          <label>금액<input name="amount" type="number" min="0" max="999999999" value="30000"></label>
          <label>영상 링크<input name="videoUrl" type="url" maxlength="300" placeholder="https://example.com/test-video" required></label>
          <label>메시지<textarea name="message" maxlength="120" placeholder="이 링크는 테스트용입니다."></textarea></label>
          <label>표시 대상<input name="target" maxlength="24" value="전체 플레이어"></label>
          <button class="admin-btn admin-primary">테스트 영상 후원 보내기</button>
        </form>
        <section class="admin-card admin-debug"><div class="admin-card-head"><span>관리자 디버그 권한</span><b>비랭킹</b></div>
          <p class="admin-warning">하나라도 켜진 런은 리더보드에 저장되지 않습니다. 현재 열린 게임 탭에만 적용됩니다.</p>
          ${(['roomBypass: 꽉 찬 방 입장 허용','fly: 비행 이동','noclip: 맵 투과','reveal: 답·목표 공개','outOfBounds: 맵 경계 해제'] as const).map(pair => { const [key,label] = pair.split(': '); return `<label class="admin-switch"><span>${label}</span><input type="checkbox" data-debug="${key}" ${state[key as keyof AdminDebugState] ? 'checked' : ''}><i></i></label>` }).join('')}
          <button class="admin-btn" data-reset>디버그 권한 모두 끄기</button>
        </section>
      </section>
      <div class="admin-log" role="status">대기 중 — 게임 탭을 함께 열면 테스트 이벤트가 즉시 표시됩니다.</div>
    </main>`
  app.querySelectorAll<HTMLInputElement>('[data-debug]').forEach(input => input.addEventListener('change', () => {
    const key = input.dataset.debug as keyof AdminDebugState
    state[key] = input.checked
    publishAdminEvent({ type: 'debug-state', state })
    log(`${input.checked ? '활성화' : '비활성화'}: ${input.parentElement?.querySelector('span')?.textContent}`)
  }))
  app.querySelector<HTMLElement>('[data-reset]')!.addEventListener('click', () => {
    state = { ...DEFAULT_ADMIN_STATE }; publishAdminEvent({ type: 'debug-state', state }); render(); log('관리자 디버그 권한을 모두 해제했습니다.')
  })
  app.querySelector<HTMLFormElement>('[data-form="sponsor"]')!.addEventListener('submit', e => {
    e.preventDefault(); const f = new FormData(e.currentTarget as HTMLFormElement)
    publishAdminEvent({ type: 'fake-sponsor', name: text(f.get('name'), 24), amount: Number(f.get('amount')), message: text(f.get('message'), 120), target: text(f.get('target'), 24) }); log('가짜 후원 이벤트를 전송했습니다.')
  })
  app.querySelector<HTMLFormElement>('[data-form="video"]')!.addEventListener('submit', e => {
    e.preventDefault(); const f = new FormData(e.currentTarget as HTMLFormElement); const url = text(f.get('videoUrl'), 300)
    if (!/^https?:\/\//i.test(url)) { log('http 또는 https 링크만 테스트 이벤트로 전송할 수 있습니다.'); return }
    publishAdminEvent({ type: 'fake-video', name: text(f.get('name'), 24), amount: Number(f.get('amount')), message: text(f.get('message'), 120), videoUrl: url, target: text(f.get('target'), 24) }); log('가짜 영상 후원 링크 이벤트를 전송했습니다.')
  })
}
function log(message: string): void { const el = app.querySelector<HTMLElement>('.admin-log'); if (el) el.textContent = message }
render()
