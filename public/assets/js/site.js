'use strict'

/**
 * Blockium sitesi ortak katmanı: mobil menü, kopyalama, giriş bildirimi,
 * biçimlendirme yardımcıları ve pelerin dokusu hesabı.
 */
;(function () {
	const head = document.querySelector('.site-head')
	const menuButton = document.querySelector('[data-menu-btn]')
	const menuLabel = document.querySelector('[data-menu-label]')

	function setMenu(open) {
		if (!head || !menuButton) return
		head.classList.toggle('is-open', open)
		menuButton.setAttribute('aria-expanded', String(open))
		if (menuLabel) menuLabel.textContent = open ? 'Kapat' : 'Menü'
	}

	if (head && menuButton) {
		menuButton.addEventListener('click', () => {
			setMenu(!head.classList.contains('is-open'))
		})

		head.querySelectorAll('.nav a').forEach((link) => {
			link.addEventListener('click', () => setMenu(false))
		})

		document.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') setMenu(false)
		})

		document.addEventListener('click', (event) => {
			if (head.classList.contains('is-open') && !head.contains(event.target)) setMenu(false)
		})

		window.addEventListener('resize', () => {
			if (window.innerWidth > 980) setMenu(false)
		})
	}

	/* ---------- kopyalama ---------- */

	function copyFallback(text) {
		const area = document.createElement('textarea')
		area.value = text
		area.setAttribute('readonly', '')
		area.style.position = 'fixed'
		area.style.top = '-1000px'
		document.body.appendChild(area)
		area.select()
		let ok = false
		try {
			ok = document.execCommand('copy')
		} catch {
			ok = false
		}
		document.body.removeChild(area)
		return ok
	}

	async function copyText(text) {
		if (navigator.clipboard && window.isSecureContext) {
			try {
				await navigator.clipboard.writeText(text)
				return true
			} catch {
				return copyFallback(text)
			}
		}
		return copyFallback(text)
	}

	function flashCopy(button, ok) {
		if (!button) return
		const original = button.dataset.originalLabel || button.textContent
		button.dataset.originalLabel = original
		button.textContent = ok ? 'Kopyalandı' : 'Olmadı'
		button.classList.toggle('is-done', ok)
		window.clearTimeout(Number(button.dataset.copyTimer || 0))
		button.dataset.copyTimer = String(
			window.setTimeout(() => {
				button.textContent = original
				button.classList.remove('is-done')
			}, 1800),
		)
	}

	document.addEventListener('click', async (event) => {
		const button = event.target.closest('[data-copy], [data-copy-target]')
		if (!button) return
		let text = button.getAttribute('data-copy') || ''
		const targetSelector = button.getAttribute('data-copy-target')
		if (!text && targetSelector) {
			const source = document.querySelector(targetSelector)
			text = source?.textContent?.trim() || ''
		}
		if (!text) return
		flashCopy(button, await copyText(text))
	})

	/* ---------- bildirim ---------- */

	function showNotice(message, isError = false) {
		if (!message) return
		const notice = document.createElement('div')
		notice.className = `notice${isError ? ' is-error' : ''}`
		notice.setAttribute('role', 'status')
		notice.textContent = message
		document.body.appendChild(notice)
		window.setTimeout(() => notice.classList.add('is-leaving'), 4200)
		window.setTimeout(() => notice.remove(), 4550)
	}

	/* ---------- biçimlendirme ---------- */

	function numberOrNull(value) {
		const number = Number(value)
		return Number.isFinite(number) ? number : null
	}

	function formatNumber(value) {
		const number = numberOrNull(value)
		return number === null ? '—' : number.toLocaleString('tr-TR')
	}

	function formatBytes(value) {
		const bytes = numberOrNull(value)
		if (bytes === null || bytes <= 0) return '—'
		if (bytes >= 1024 * 1024 * 1024) {
			return `${(bytes / (1024 * 1024 * 1024)).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} GB`
		}
		if (bytes >= 1024 * 1024) {
			return `${(bytes / (1024 * 1024)).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`
		}
		return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('tr-TR')} KB`
	}

	function formatDate(seconds) {
		const value = numberOrNull(seconds)
		if (value === null) return '—'
		return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }).format(
			new Date(value * 1000),
		)
	}

	function formatShortDate(seconds) {
		const value = numberOrNull(seconds)
		if (value === null) return ''
		return new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }).format(
			new Date(value * 1000),
		)
	}

	async function fetchJson(url, options = {}) {
		const response = await fetch(url, {
			credentials: 'same-origin',
			...options,
			headers: { accept: 'application/json', ...(options.headers || {}) },
		})
		if (!response.ok) {
			let detail = null
			try {
				detail = await response.json()
			} catch {
				detail = null
			}
			const error = new Error(detail?.error || `HTTP ${response.status}`)
			error.status = response.status
			error.data = detail
			throw error
		}
		return response.json()
	}

	async function fetchJsonRetry(url, options = {}, attempts = 2) {
		let lastError = null
		for (let index = 0; index < attempts; index += 1) {
			try {
				return await fetchJson(url, options)
			} catch (error) {
				lastError = error
				if (index < attempts - 1) await new Promise((resolve) => window.setTimeout(resolve, 350))
			}
		}
		throw lastError
	}

	/* ---------- pelerin dokusu ---------- */

	const FRAME_HEIGHT = 16 / 10

	function clampCrop(crop, width, height) {
		const value = crop || {}
		const w = Math.min(Math.max(1, numberOrNull(value.w) ?? width), width)
		const h = Math.min(Math.max(1, numberOrNull(value.h) ?? height), height)
		return {
			x: Math.min(Math.max(0, numberOrNull(value.x) ?? 0), width - w),
			y: Math.min(Math.max(0, numberOrNull(value.y) ?? 0), height - h),
			w,
			h,
		}
	}

	function applyCapeCrop(image, cape) {
		if (!image) return
		const width = Math.max(1, numberOrNull(cape?.width) ?? 64)
		const height = Math.max(1, numberOrNull(cape?.height) ?? 32)
		const crop = clampCrop(cape?.crop, width, height)
		const scale = Math.min(1 / crop.w, FRAME_HEIGHT / crop.h)
		const offsetX = (1 - crop.w * scale) / 2 - crop.x * scale
		const offsetY = (FRAME_HEIGHT - crop.h * scale) / 2 - crop.y * scale

		image.style.position = 'absolute'
		image.style.maxWidth = 'none'
		image.style.maxHeight = 'none'
		image.style.width = `${width * scale * 100}%`
		image.style.height = `${((height * scale) / FRAME_HEIGHT) * 100}%`
		image.style.left = `${offsetX * 100}%`
		image.style.top = `${(offsetY / FRAME_HEIGHT) * 100}%`
		image.style.objectFit = 'fill'
		image.style.imageRendering = 'pixelated'
	}

	/* ---------- giriş sonucu ---------- */

	const loginMessages = {
		ok: 'Discord ile giriş yapıldı.',
		cancelled: 'Discord girişi iptal edildi.',
		state: 'Giriş doğrulanamadı, tekrar dene.',
		token: 'Discord ile bağlantı kurulamadı, tekrar dene.',
		profile: 'Discord profili alınamadı, tekrar dene.',
		banned: 'Bu hesap yasaklandı.',
		unconfigured: 'Discord girişi henüz ayarlanmadı.',
	}

	const params = new URLSearchParams(window.location.search)
	const loginResult = params.get('login')
	if (loginResult) {
		showNotice(loginMessages[loginResult] || 'Giriş tamamlanamadı.', loginResult !== 'ok')
		params.delete('login')
		const query = params.toString()
		window.history.replaceState(
			{},
			'',
			`${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
		)
	}

	/* ---------- üst çubuktaki hesap bağlantısı ---------- */

	async function refreshAccountLinks() {
		const links = Array.from(document.querySelectorAll('[data-account-link]'))
		if (!links.length) return
		try {
			const response = await fetch('/api/me', { credentials: 'same-origin', headers: { accept: 'application/json' } })
			if (!response.ok) return
			const data = await response.json()
			const user = data?.user
			if (!user) return
			const name = user.globalName || user.username || ''
			if (!name) return
			links.forEach((link) => {
				const label = link.querySelector('[data-account-label]') || link
				label.textContent = name
				link.classList.add('is-signed-in')
			})
		} catch {
			// Oturum bilgisi alınamazsa bağlantı "Giriş" olarak kalır.
		}
	}

	void refreshAccountLinks()

	window.Blockium = {
		showNotice,
		copyText,
		flashCopy,
		formatNumber,
		formatBytes,
		formatDate,
		formatShortDate,
		fetchJson,
		fetchJsonRetry,
		applyCapeCrop,
		clampCrop,
	}
})()
