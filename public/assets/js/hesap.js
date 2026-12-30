'use strict'

/** Hesap sayfası: Discord oturumu, üyelik durumu ve pelerin seçimi. */
;(function () {
	const B = window.Blockium
	if (!B) return

	const gate = document.getElementById('accountGate')
	const note = document.getElementById('accountNote')
	const profile = document.getElementById('profile')
	const capesSection = document.getElementById('capesSection')
	const capeGrid = document.getElementById('capeGrid')
	const capesEmpty = document.getElementById('capesEmpty')
	const capeStatus = document.getElementById('capeStatus')
	const clearCapeButton = document.getElementById('clearCape')
	const capesCount = document.getElementById('capesCount')

	let busy = false
	let selectedCapeId = null

	function el(tag, className, text) {
		const node = document.createElement(tag)
		if (className) node.className = className
		if (text !== undefined && text !== null) node.textContent = text
		return node
	}

	function initialFor(name) {
		const parts = String(name || '?')
			.trim()
			.split(/[\s._-]+/)
			.filter(Boolean)
		if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase()
		return String(name || '?').trim().slice(0, 1).toUpperCase() || '?'
	}

	function setStatus(message, kind = '') {
		if (!capeStatus) return
		capeStatus.textContent = message || ''
		capeStatus.classList.toggle('is-error', kind === 'error')
		capeStatus.classList.toggle('is-ok', kind === 'ok')
	}

	function renderTags(tags) {
		const host = document.getElementById('displayTags')
		if (!host) return
		host.replaceChildren()
		const list = Array.isArray(tags) ? tags : []
		for (const tag of list) {
			const label = String(tag?.label || '').trim()
			if (!label) continue
			host.appendChild(el('span', 'owner-tag', label))
		}
	}

	function renderAvatar(user, name) {
		const image = document.getElementById('avatarImage')
		const fallback = document.getElementById('avatarFallback')
		if (!image || !fallback) return

		const showFallback = () => {
			image.hidden = true
			image.removeAttribute('src')
			fallback.textContent = initialFor(name)
			fallback.hidden = false
		}

		if (user.avatarUrl) {
			image.onerror = showFallback
			fallback.hidden = true
			image.alt = ''
			image.src = user.avatarUrl
			image.hidden = false
		} else {
			showFallback()
		}
	}

	function renderProfile(user) {
		const name = user.globalName || user.username || 'Discord kullanıcısı'
		document.getElementById('displayName').textContent = name
		document.getElementById('handle').textContent = user.username ? `@${user.username}` : ''
		renderTags(user.tags)
		renderAvatar(user, name)

		const joined = document.getElementById('joinedAt')
		if (joined) joined.textContent = user.createdAt ? `${B.formatDate(user.createdAt)} tarihinden beri` : ''

		const status = document.getElementById('accountStatus')
		if (status) {
			status.replaceChildren()
			status.appendChild(document.createTextNode('Hesap durumu: '))
			status.appendChild(el('strong', null, user.banned ? 'Yasaklı' : 'Aktif'))
		}
	}

	/* ---------- üyelik durumu ---------- */

	function safeHttps(value) {
		try {
			const url = new URL(value)
			return url.protocol === 'https:' ? url.toString() : null
		} catch {
			return null
		}
	}

	async function loadMembership() {
		const box = document.getElementById('memberStatus')
		if (!box) return
		try {
			const data = await B.fetchJsonRetry('/api/launcher/me')
			const membership = data?.membership
			if (!membership) {
				box.hidden = true
				return
			}
			box.hidden = false
			box.classList.toggle('is-off', !membership.allowed)
			box.replaceChildren()
			box.appendChild(document.createTextNode(membership.message || (membership.allowed ? 'Discord sunucusunda üyesin.' : 'Sunucu üyeliği doğrulanamadı.')))
			if (!membership.allowed) {
				const invite = safeHttps(membership.invite)
				if (invite) {
					box.appendChild(document.createTextNode(' '))
					const link = el('a', null, 'Sunucuya katıl')
					link.href = invite
					link.target = '_blank'
					link.rel = 'noopener noreferrer'
					box.appendChild(link)
				}
			}
		} catch {
			box.hidden = true
		}
	}

	/* ---------- pelerinler ---------- */

	function buildCapeButton(cape) {
		const button = document.createElement('button')
		button.type = 'button'
		button.className = 'cape-tile'
		if (cape.equipped) button.classList.add('is-equipped')
		button.setAttribute('aria-pressed', String(Boolean(cape.equipped)))
		button.setAttribute(
			'aria-label',
			`${cape.name || 'Pelerin'} pelerinini ${cape.equipped ? 'çıkar' : 'kuşan'}`,
		)

		const frame = el('span', 'cape-frame')
		const image = document.createElement('img')
		image.alt = ''
		image.loading = 'lazy'
		image.decoding = 'async'
		image.addEventListener('load', () => B.applyCapeCrop(image, cape))
		image.src = cape.url
		B.applyCapeCrop(image, cape)
		frame.appendChild(image)

		const name = el('span', 'cape-name')
		name.appendChild(document.createTextNode(cape.name || 'Pelerin'))
		if (cape.equipped) name.appendChild(el('span', 'cape-state', 'Kuşanıldı'))

		button.appendChild(frame)
		button.appendChild(name)
		button.addEventListener('click', () => void equip(cape))
		return button
	}

	function renderCapes(capes) {
		if (!capeGrid) return
		capeGrid.replaceChildren()
		for (const cape of capes) {
			const item = document.createElement('li')
			item.appendChild(buildCapeButton(cape))
			capeGrid.appendChild(item)
		}
		if (capesEmpty) {
			capesEmpty.textContent = 'Galeride henüz pelerin yok.'
			capesEmpty.hidden = capes.length > 0
		}
		if (capesCount) capesCount.textContent = capes.length ? `${capes.length} pelerin` : ''
		if (clearCapeButton) clearCapeButton.hidden = selectedCapeId === null
	}

	async function loadCapes() {
		const data = await B.fetchJsonRetry('/api/capes')
		const capes = Array.isArray(data?.capes) ? data.capes : []
		const equipped = capes.find((cape) => cape.equipped)
		selectedCapeId = equipped ? equipped.id : null
		renderCapes(capes)
	}

	async function equip(cape) {
		if (busy) return
		busy = true
		const nextId = cape.equipped ? null : cape.id
		setStatus(nextId === null ? 'Pelerin çıkarılıyor…' : 'Pelerin kuşanılıyor…')
		try {
			const response = await fetch('/api/capes', {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify({ capeId: nextId }),
			})
			const data = await response.json().catch(() => ({}))
			if (!response.ok) throw new Error(data.error || 'Pelerin kaydedilemedi.')
			selectedCapeId = nextId
			await loadCapes()
			setStatus(nextId === null ? 'Pelerin çıkarıldı.' : `“${cape.name}” kuşanıldı.`, 'ok')
		} catch (error) {
			setStatus(error.message || 'Pelerin kaydedilemedi.', 'error')
		} finally {
			busy = false
		}
	}

	clearCapeButton?.addEventListener('click', async () => {
		if (busy || selectedCapeId === null) return
		busy = true
		setStatus('Pelerin çıkarılıyor…')
		try {
			const response = await fetch('/api/capes', {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify({ capeId: null }),
			})
			const data = await response.json().catch(() => ({}))
			if (!response.ok) throw new Error(data.error || 'Pelerin çıkarılamadı.')
			selectedCapeId = null
			await loadCapes()
			setStatus('Pelerin çıkarıldı.', 'ok')
		} catch (error) {
			setStatus(error.message || 'Pelerin çıkarılamadı.', 'error')
		} finally {
			busy = false
		}
	})

	document.getElementById('logout')?.addEventListener('click', async (event) => {
		const button = event.currentTarget
		button.disabled = true
		try {
			await fetch('/api/me', { method: 'DELETE', credentials: 'same-origin' })
		} catch {
			// Çerez yine de temizlenmemiş olabilir; ana sayfaya dönülür.
		}
		window.location.href = '/'
	})

	/* ---------- açılış ---------- */

	async function boot() {
		let user = null
		try {
			const data = await B.fetchJson('/api/me')
			user = data?.user || null
		} catch {
			user = null
			B.showNotice('Hesap bilgisi şu an alınamadı. Giriş için tekrar dene.', true)
		}

		if (!user) {
			if (gate) gate.hidden = false
			if (note) note.hidden = false
			if (profile) profile.hidden = true
			if (capesSection) capesSection.hidden = true
			return
		}

		if (gate) gate.hidden = true
		if (note) note.hidden = true
		if (profile) profile.hidden = false
		if (capesSection) capesSection.hidden = false

		renderProfile(user)
		void loadMembership()

		try {
			if (capesEmpty) {
				capesEmpty.textContent = 'Pelerinler yükleniyor…'
				capesEmpty.hidden = false
			}
			await loadCapes()
		} catch {
			if (capesEmpty) {
				capesEmpty.textContent = 'Pelerin galerisi şu an alınamıyor.'
				capesEmpty.hidden = false
			}
			setStatus('Pelerinler yüklenemedi.', 'error')
		}
	}

	void boot()
})()
