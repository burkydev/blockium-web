'use strict';

/**
 * Blocky — Blockium AI destek asistanı.
 *
 * Sol altta yüzen balon + sohbet paneli oluşturur. Cevaplar aynı kaynaktaki
 * /api/support ucundan gelir; API anahtarı yalnızca sunucuda tutulur.
 * Sohbet geçmişi sekme oturumu boyunca saklanır.
 */
(function () {
	const HISTORY_KEY = 'blocky_messages_v1'
	const DISMISS_KEY = 'blocky_teaser_dismissed_v1'
	const MAX_STORED = 40
	const MAX_PAYLOAD = 12
	const MAX_CHARS = 1000

	const CHIPS = [
		'Nasıl indirebilirim?',
		'VIP nasıl çalışır?',
		'Uygulama güvenli mi?',
		"Discord'a nasıl katılırım?",
	]

	if (document.getElementById('blocky')) return

	const root = document.createElement('div')
	root.id = 'blocky'
	root.innerHTML = `
		<div class="bx-teaser" id="bxTeaser" hidden>
			<div class="bx-top">
				<button class="bx-x" id="bxTeaserClose" type="button" aria-label="Tanıtımı kapat">×</button>
				<span class="bx-live">Canlı Destek</span>
			</div>
			<p class="bx-hello">Merhaba, ben Blocky <span aria-hidden="true">👋</span></p>
			<p class="bx-sub">Size nasıl yardımcı olabilirim?</p>
		</div>
		<button class="bx-fab" id="bxFab" type="button" aria-label="Blocky AI destek sohbetini aç" aria-haspopup="dialog" aria-expanded="false">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3C6.9 3 2.8 6.5 2.8 10.8c0 2.3 1.2 4.4 3.1 5.8-.2 1.2-.8 2.3-1.6 3.1-.2.2 0 .6.3.5 2.1-.3 3.9-1.1 5.2-2.1.7.1 1.4.2 2.2.2 5.1 0 9.2-3.5 9.2-7.5S17.1 3 12 3Z"/></svg>
		</button>
		<section class="bx-panel" id="bxPanel" role="dialog" aria-label="Blocky destek sohbeti" hidden>
			<header class="bx-head">
				<img class="bx-avatar" src="/assets/img/blocky.png" alt="" width="42" height="42" decoding="async" aria-hidden="true" />
				<div class="bx-id">
					<strong>Blocky</strong>
					<span><i class="bx-dot"></i> Çevrimiçi · AI destek</span>
				</div>
				<button class="bx-x" id="bxClose" type="button" aria-label="Sohbeti kapat">×</button>
			</header>
			<div class="bx-msgs" id="bxMsgs" role="log" aria-live="polite" aria-relevant="additions"></div>
			<div class="bx-chips" id="bxChips"></div>
			<form class="bx-form" id="bxForm" autocomplete="off">
				<textarea class="bx-input" id="bxInput" rows="1" maxlength="${MAX_CHARS}" placeholder="Bir soru yaz..." aria-label="Mesajın"></textarea>
				<button class="bx-send" id="bxSend" type="submit" aria-label="Gönder" disabled>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3.4 20.4 21.8 12 3.4 3.6l2.9 7.2 9.3 1.2-9.3 1.2-2.9 7.2Z"/></svg>
				</button>
			</form>
			<p class="bx-note">Yapay zekâ yanıtları hata içerebilir.</p>
		</section>
	`
	document.body.appendChild(root)

	const teaser = document.getElementById('bxTeaser')
	const fab = document.getElementById('bxFab')
	const panel = document.getElementById('bxPanel')
	const msgs = document.getElementById('bxMsgs')
	const chips = document.getElementById('bxChips')
	const form = document.getElementById('bxForm')
	const input = document.getElementById('bxInput')
	const send = document.getElementById('bxSend')

	let messages = loadHistory()
	let busy = false
	let typingEl = null

	/* — Geçmiş — */

	function loadHistory() {
		try {
			const raw = sessionStorage.getItem(HISTORY_KEY)
			if (!raw) return []
			const parsed = JSON.parse(raw)
			if (!Array.isArray(parsed)) return []
			return parsed
				.filter(
					(item) =>
						item &&
						(item.role === 'user' || item.role === 'assistant') &&
						typeof item.content === 'string' &&
						item.content.trim(),
				)
				.slice(-MAX_STORED)
		} catch {
			return []
		}
	}

	function saveHistory() {
		try {
			sessionStorage.setItem(HISTORY_KEY, JSON.stringify(messages.slice(-MAX_STORED)))
		} catch {
			// Depolama kapalıysa sohbet yine de çalışır.
		}
	}

	/* — Görsel — */

	function greeting() {
		return 'Merhaba, ben Blocky 👋 Blockium hakkında ne öğrenmek istersin?'
	}

	function addBubble(role, text, isError = false) {
		const el = document.createElement('div')
		el.className = `bx-msg bx-msg--${role === 'user' ? 'user' : 'bot'}`
		if (isError) el.classList.add('bx-msg--error')
		el.textContent = text
		msgs.appendChild(el)
		scrollToBottom()
		return el
	}

	function renderAll() {
		msgs.replaceChildren()
		addBubble('assistant', greeting())
		for (const item of messages) {
			addBubble(item.role, item.content, Boolean(item.error))
		}
		updateChips()
		scrollToBottom()
	}

	function scrollToBottom() {
		msgs.scrollTop = msgs.scrollHeight
	}

	function updateChips() {
		const hasUser = messages.some((item) => item.role === 'user')
		chips.hidden = hasUser
	}

	function showTyping() {
		hideTyping()
		typingEl = document.createElement('div')
		typingEl.className = 'bx-typing'
		typingEl.setAttribute('aria-label', 'Blocky yazıyor')
		typingEl.innerHTML = '<i></i><i></i><i></i>'
		msgs.appendChild(typingEl)
		scrollToBottom()
	}

	function hideTyping() {
		if (typingEl) {
			typingEl.remove()
			typingEl = null
		}
	}

	/* — Panel aç/kapat — */

	function dismissTeaser() {
		teaser.hidden = true
		try {
			localStorage.setItem(DISMISS_KEY, '1')
		} catch {
			// yoksay
		}
	}

	function open() {
		dismissTeaser()
		fab.hidden = true
		panel.hidden = false
		fab.setAttribute('aria-expanded', 'true')
		renderAll()
		window.setTimeout(() => input.focus(), 60)
	}

	function close() {
		panel.hidden = true
		fab.hidden = false
		fab.setAttribute('aria-expanded', 'false')
		fab.focus()
	}

	fab.addEventListener('click', open)
	teaser.addEventListener('click', (event) => {
		if (event.target.closest('.bx-x')) return
		open()
	})

	document.getElementById('bxTeaserClose').addEventListener('click', (event) => {
		event.stopPropagation()
		dismissTeaser()
	})

	document.getElementById('bxClose').addEventListener('click', close)

	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape' && !panel.hidden) close()
	})

	/* — Öneri çipleri — */

	for (const label of CHIPS) {
		const chip = document.createElement('button')
		chip.type = 'button'
		chip.textContent = label
		chip.addEventListener('click', () => {
			if (busy) return
			sendMessage(label)
		})
		chips.appendChild(chip)
	}

	/* — Girdi — */

	function autoGrow() {
		input.style.height = 'auto'
		input.style.height = `${Math.min(input.scrollHeight, 104)}px`
	}

	function syncSend() {
		send.disabled = busy || !input.value.trim()
	}

	input.addEventListener('input', () => {
		autoGrow()
		syncSend()
	})

	input.addEventListener('keydown', (event) => {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault()
			if (!send.disabled) form.requestSubmit()
		}
	})

	form.addEventListener('submit', (event) => {
		event.preventDefault()
		if (busy) return
		const text = input.value.trim()
		if (!text) return
		sendMessage(text)
	})

	/* — Gönderim — */

	function payloadMessages() {
		return messages
			.filter((item) => !item.error)
			.slice(-MAX_PAYLOAD)
			.map((item) => ({ role: item.role, content: item.content }))
	}

	async function sendMessage(text) {
		const content = text.slice(0, MAX_CHARS).trim()
		if (!content || busy) return

		busy = true
		input.value = ''
		autoGrow()
		syncSend()

		messages.push({ role: 'user', content })
		saveHistory()
		addBubble('user', content)
		updateChips()
		showTyping()

		let reply = ''
		let failed = false

		const controller = new AbortController()
		const timer = window.setTimeout(() => controller.abort(), 30000)

		try {
			const response = await fetch('/api/support', {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ messages: payloadMessages() }),
				signal: controller.signal,
			})
			const data = await response.json().catch(() => null)
			if (response.ok && data && typeof data.reply === 'string' && data.reply.trim()) {
				reply = data.reply.trim()
			} else {
				failed = true
				reply =
					(data && typeof data.message === 'string' && data.message) ||
					'Şu anda yanıt veremiyorum. Biraz sonra tekrar dene.'
			}
		} catch (error) {
			failed = true
			reply =
				error && error.name === 'AbortError'
					? 'Yanıt gecikti, tekrar dene.'
					: 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.'
		} finally {
			window.clearTimeout(timer)
		}

		busy = false
		hideTyping()
		messages.push({ role: 'assistant', content: reply, ...(failed ? { error: true } : {}) })
		saveHistory()
		addBubble('assistant', reply, failed)
		syncSend()
		if (!panel.hidden) input.focus()
	}

	/* — Açılış — */

	let dismissed = false
	try {
		dismissed = localStorage.getItem(DISMISS_KEY) === '1'
	} catch {
		dismissed = false
	}

	if (!dismissed && messages.length === 0) {
		window.setTimeout(() => {
			if (panel.hidden && !dismissed) teaser.hidden = false
		}, 1200)
	}
})()
