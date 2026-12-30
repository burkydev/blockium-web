'use strict'

/**
 * Yönetim paneli kabuğu: sayfa arama ( / ), bildirim merkezi (gerçek API:
 * bekleyen duyuru kuyruğu + başarısız sağlık kontrolleri) ve profil menüsü
 * (hesap bağlantıları, bu tarayıcıdaki oturumu kapatma).
 */
;(() => {
	const byId = (id) => document.getElementById(id)
	const READ_KEY = 'blockium.admin.notifications.read.v1'
	const CHECK_LABELS = {
		token: 'Bot tokeni',
		guild: 'Discord sunucusu',
		memberRole: 'Üye rolü',
		vipRole: 'VIP rolü',
		channel: 'Duyuru kanalı',
	}
	const SKIP_VIEWS = new Set(['user'])

	const state = {
		openPop: null,
		openBtn: null,
		notifications: [],
		notifLoading: false,
		notifError: '',
	}

	function el(tag, className, text) {
		const node = document.createElement(tag)
		if (className) node.className = className
		if (text !== undefined) node.textContent = text
		return node
	}

	function toast(message, isError) {
		if (typeof window.toast === 'function') window.toast(message, Boolean(isError))
	}

	/* ------------------------------- açılır paneller ------------------------------- */

	function closePops(restoreFocus = false) {
		for (const id of ['adminSearchPop', 'notifPanel', 'profilePanel']) {
			const panel = byId(id)
			if (panel) panel.hidden = true
		}
		for (const id of ['adminSearchBtn', 'notifBtn', 'profileBtn']) {
			const btn = byId(id)
			if (btn) btn.setAttribute('aria-expanded', 'false')
		}
		if (restoreFocus && state.openBtn) state.openBtn.focus()
		state.openPop = null
		state.openBtn = null
	}

	function togglePop(panelId, btnId) {
		const panel = byId(panelId)
		const btn = byId(btnId)
		if (!panel || !btn) return
		const isOpen = !panel.hidden
		closePops()
		if (isOpen) return
		panel.hidden = false
		btn.setAttribute('aria-expanded', 'true')
		state.openPop = panelId
		state.openBtn = btn
	}

	/* ------------------------------- arama ------------------------------- */

	function viewEntries() {
		if (typeof titles !== 'object' || !titles) return []
		return Object.entries(titles)
			.filter(([view, value]) => !SKIP_VIEWS.has(view) && Array.isArray(value))
			.map(([view, value]) => ({ view, title: value[0] || view, subtitle: value[1] || '' }))
	}

	function renderSearchResults(query) {
		const list = byId('adminSearchResults')
		const empty = byId('adminSearchEmpty')
		if (!list) return
		const needle = query
			.toLocaleLowerCase('tr-TR')
			.trim()
		const matches = viewEntries().filter((entry) => {
			if (!needle) return true
			return `${entry.title} ${entry.subtitle} ${entry.view}`.toLocaleLowerCase('tr-TR').includes(needle)
		})

		list.replaceChildren(
			...matches.map((entry) => {
				const item = el('button', 'admin-search-result')
				item.type = 'button'
				item.dataset.view = entry.view
				item.appendChild(el('span', null, entry.title))
				item.appendChild(el('small', null, entry.view))
				item.addEventListener('click', () => {
					closePops()
					if (typeof window.switchView === 'function') window.switchView(entry.view)
				})
				return item
			}),
		)
		if (empty) empty.hidden = matches.length > 0
	}

	function openSearch() {
		const panel = byId('adminSearchPop')
		const btn = byId('adminSearchBtn')
		const input = byId('adminSearchInput')
		if (!panel || !btn) return
		if (state.openPop !== 'adminSearchPop') togglePop('adminSearchPop', 'adminSearchBtn')
		if (input) {
			input.value = ''
			renderSearchResults('')
			input.focus()
		}
	}

	function initSearch() {
		const btn = byId('adminSearchBtn')
		const input = byId('adminSearchInput')
		if (!btn || !input) return

		btn.addEventListener('click', () => {
			if (state.openPop === 'adminSearchPop') {
				closePops(true)
				return
			}
			openSearch()
		})
		input.addEventListener('input', () => renderSearchResults(input.value))
		input.addEventListener('keydown', (event) => {
			if (event.key === 'ArrowDown') {
				const first = byId('adminSearchResults')?.querySelector('.admin-search-result')
				if (first) {
					event.preventDefault()
					first.focus()
				}
			}
			if (event.key === 'Enter') {
				const first = byId('adminSearchResults')?.querySelector('.admin-search-result')
				if (first) {
					event.preventDefault()
					first.click()
				}
			}
		})

		document.addEventListener('keydown', (event) => {
			if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
			const target = event.target
			if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return
			const gate = byId('gate')
			if (gate && !gate.hidden) return
			event.preventDefault()
			openSearch()
		})

		renderSearchResults('')
	}

	/* ------------------------------- bildirimler ------------------------------- */

	function readSignatures() {
		try {
			const raw = localStorage.getItem(READ_KEY)
			const parsed = raw ? JSON.parse(raw) : {}
			return parsed && typeof parsed === 'object' ? parsed : {}
		} catch {
			return {}
		}
	}

	function writeSignatures(map) {
		try {
			localStorage.setItem(READ_KEY, JSON.stringify(map))
		} catch {
			/* depolama kapalıysa okundu durumu oturumla sınırlı kalır */
		}
	}

	function notificationSignature(item) {
		return item.signature || item.id
	}

	function unreadNotifications() {
		const read = readSignatures()
		return state.notifications.filter((item) => !read[notificationSignature(item)])
	}

	function updateNotifDot() {
		const dot = byId('notifDot')
		const btn = byId('notifBtn')
		const count = unreadNotifications().length
		if (dot) dot.hidden = count === 0
		if (btn) {
			const label = count ? `Bildirimler (${count} okunmamış)` : 'Bildirimler'
			btn.setAttribute('aria-label', label)
			btn.title = label
		}
	}

	function renderNotifications() {
		const list = byId('notifList')
		const empty = byId('notifEmpty')
		if (!list) return

		if (state.notifError) {
			list.replaceChildren()
			if (empty) {
				empty.textContent = state.notifError
				empty.hidden = false
			}
			return
		}

		const read = readSignatures()
		const items = state.notifications
		if (!items.length) {
			list.replaceChildren()
			if (empty) {
				empty.textContent = state.notifLoading ? 'Yükleniyor…' : 'Şu an bekleyen bildirim yok.'
				empty.hidden = false
			}
			return
		}
		if (empty) empty.hidden = true

		list.replaceChildren(
			...items.map((item) => {
				const unread = !read[notificationSignature(item)]
				const btn = el('button', `admin-notif-item${unread ? ' is-unread' : ''}`)
				btn.type = 'button'
				const dot = el('i')
				dot.setAttribute('aria-hidden', 'true')
				btn.appendChild(dot)
				const text = el('span')
				text.appendChild(el('strong', null, item.title))
				text.appendChild(el('small', null, item.body))
				btn.appendChild(text)
				btn.addEventListener('click', () => {
					const current = readSignatures()
					current[notificationSignature(item)] = Date.now()
					writeSignatures(current)
					updateNotifDot()
					renderNotifications()
					closePops()
					if (item.view && typeof window.switchView === 'function') window.switchView(item.view)
				})
				return btn
			}),
		)
		updateNotifDot()
	}

	async function loadNotifications() {
		if (state.notifLoading) return
		state.notifLoading = true
		state.notifError = ''

		const fetchView = async (view) => {
			const response = await fetch(`/api/admin?view=${view}`, {
				credentials: 'same-origin',
				headers: { accept: 'application/json' },
			})
			if (!response.ok) throw new Error(`HTTP ${response.status}`)
			return response.json()
		}

		const [overviewResult, healthResult] = await Promise.allSettled([fetchView('overview'), fetchView('health')])

		if (overviewResult.status === 'rejected' && healthResult.status === 'rejected') {
			state.notifLoading = false
			state.notifications = []
			state.notifError = 'Bildirimler yüklenemedi.'
			renderNotifications()
			return
		}

		const items = []
		if (overviewResult.status === 'fulfilled') {
			const queued = Number(overviewResult.value?.stats?.queue) || 0
			if (queued > 0) {
				items.push({
					id: 'queue',
					signature: `queue:${queued}`,
					title: 'Duyuru kuyruğu',
					body: `${queued} duyuru onay bekliyor.`,
					view: 'queue',
				})
			}
		}
		if (healthResult.status === 'fulfilled') {
			const checks = healthResult.value?.checks || {}
			for (const [key, check] of Object.entries(checks)) {
				if (!check || check.ok) continue
				items.push({
					id: `health:${key}`,
					signature: `health:${key}:${check.message || ''}`,
					title: CHECK_LABELS[key] || key,
					body: check.message || 'Sağlık kontrolü başarısız.',
					view: 'health',
				})
			}
		}

		state.notifLoading = false
		state.notifications = items
		renderNotifications()
	}

	function initNotifications() {
		const btn = byId('notifBtn')
		if (!btn) return

		btn.addEventListener('click', () => {
			const willOpen = state.openPop !== 'notifPanel'
			togglePop('notifPanel', 'notifBtn')
			if (willOpen) {
				renderNotifications()
				loadNotifications()
			}
		})

		byId('notifMarkAll')?.addEventListener('click', () => {
			const read = readSignatures()
			for (const item of state.notifications) read[notificationSignature(item)] = Date.now()
			writeSignatures(read)
			renderNotifications()
		})

		renderNotifications()
		// İlk yüklemede de noktayı güncel tut (görünüm değişince tekrar tazelenir).
		loadNotifications()
		window.addEventListener('hashchange', () => loadNotifications())
	}

	/* ------------------------------- profil ------------------------------- */

	async function logout() {
		const confirmed = window.confirm('Bu tarayıcıdaki Blockium oturumu kapatılsın mı?')
		if (!confirmed) return
		const btn = byId('profileLogout')
		if (btn) btn.disabled = true
		try {
			const response = await fetch('/api/me', { method: 'DELETE', credentials: 'same-origin' })
			if (!response.ok) {
				const data = await response.json().catch(() => ({}))
				throw new Error(data.error || 'Çıkış yapılamadı.')
			}
			window.location.href = '../hesap/'
		} catch (error) {
			toast(error.message || 'Çıkış yapılamadı.', true)
			if (btn) btn.disabled = false
		}
	}

	function initProfile() {
		const btn = byId('profileBtn')
		if (!btn) return
		btn.addEventListener('click', () => togglePop('profilePanel', 'profileBtn'))
		byId('profileLogout')?.addEventListener('click', logout)
	}

	/* ------------------------------- genel kapanış ------------------------------- */

	function initDismiss() {
		document.addEventListener('click', (event) => {
			if (!state.openPop) return
			const target = event.target
			if (!(target instanceof Element)) return
			if (target.closest(`#${state.openPop}`) || (state.openBtn && target.closest(`#${state.openBtn.id}`))) return
			closePops()
		})

		document.addEventListener('keydown', (event) => {
			if (event.key === 'Escape' && state.openPop) {
				event.preventDefault()
				closePops(true)
			}
		})
	}

	/* ------------------------------- başlatma ------------------------------- */

	function init() {
		initSearch()
		initNotifications()
		initProfile()
		initDismiss()
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init, { once: true })
	} else {
		init()
	}
})()
