'use strict'

/**
 * Blockium sitesi ortak katmanı: mobil menü, kopyalama, bildirim, lightbox,
 * görünür olunca açılma animasyonu, güncel kurulum yükleyici ve yardımcılar.
 * Tüm veriler gerçek API yanıtlarından gelir; hiçbir değer uydurulmaz.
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
		menuButton.addEventListener('click', () => setMenu(!head.classList.contains('is-open')))
		head.querySelectorAll('.nav a').forEach((link) => link.addEventListener('click', () => setMenu(false)))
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
		if (!text || text === '—' || text === '…') return
		const ok = await copyText(text)
		flashCopy(button, ok)
		const sponsorId = Number(button.getAttribute('data-sponsor-event') || 0)
		if (ok && sponsorId > 0) {
			const kind = button.getAttribute('data-sponsor-kind') === 'join' ? 'join' : 'copy'
			fetch('/api/launcher/server-event', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ serverId: sponsorId, kind, source: 'site' }),
				keepalive: true,
			}).catch(() => {})
		}
	})

	/* ---------- bildirim ---------- */

	function showNotice(message, isError = false) {
		if (!message) return
		document.querySelectorAll('.notice').forEach((node) => node.remove())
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
		if (value === null || value === undefined || value === '') return null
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

	/* ---------- giriş sonucu ve eski yönlendirme ---------- */

	const loginMessages = {
		ok: 'Giriş yapıldı.',
		cancelled: 'Giriş iptal edildi.',
		state: 'Giriş doğrulanamadı, tekrar dene.',
		token: 'Giriş sağlayıcısına ulaşılamadı, tekrar dene.',
		profile: 'Profil bilgisi alınamadı, tekrar dene.',
		banned: 'Bu hesap yasaklandı.',
		unconfigured: 'Discord girişi henüz ayarlanmadı.',
	}

	const params = new URLSearchParams(window.location.search)
	if (params.get('giris') === '1' && window.location.pathname === '/') {
		params.delete('giris')
		window.location.replace(`/hesap/?${params.toString() ? `${params.toString()}&` : ''}giris=1`)
		return
	}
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

	/* ---------- şifre göster / gizle ---------- */

	document.addEventListener('click', (event) => {
		const button = event.target.closest('[data-eye]')
		if (!button) return
		const input = document.getElementById(button.getAttribute('data-eye'))
		if (!input) return
		const show = input.type === 'password'
		input.type = show ? 'text' : 'password'
		button.setAttribute('aria-pressed', String(show))
		button.setAttribute('aria-label', show ? 'Şifreyi gizle' : 'Şifreyi göster')
	})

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
			// Oturum bilgisi alınamazsa bağlantı "Hesap" olarak kalır.
		}
	}

	void refreshAccountLinks()

	/* ---------- duyuru şeridi ---------- */

	async function loadAnnounceStrip() {
		const strip = document.querySelector('[data-announce-strip]')
		if (!strip) return
		try {
			const data = await fetchJsonRetry('/api/announcements')
			const first = Array.isArray(data?.announcements) ? data.announcements[0] : null
			if (!first || !first.title) return
			const text = strip.querySelector('[data-announce-text]')
			if (text) text.textContent = first.title
			strip.hidden = false
		} catch {
			strip.hidden = true
		}
	}

	void loadAnnounceStrip()

	/* ---------- güncel kurulum (site güncellemesi) ---------- */

	let installerPromise = null

	function loadInstaller(force = false) {
		if (installerPromise && !force) return installerPromise
		installerPromise = (async () => {
			const nodes = document.querySelectorAll('[data-installer], [data-installer-download], [data-installer-note]')
			if (!nodes.length) return null
			try {
				const data = await fetchJsonRetry('/api/launcher/site-update')
				const release = data?.available ? data.release : null
				if (!release || !release.version) throw new Error('Yayında kurulum yok.')

				const setAll = (key, value) => {
					document.querySelectorAll(`[data-installer="${key}"]`).forEach((node) => {
						node.textContent = value
					})
				}
				setAll('version', `v${release.version}`)
				setAll('date', formatDate(release.publishedAt || release.uploadedAt))
				setAll('size', formatBytes(release.sizeBytes))
				setAll('sha256', release.sha256 || 'Yayınlanmadı')
				setAll('filename', release.filename || 'Blockium-Setup.exe')

				document.querySelectorAll('[data-installer-copy]').forEach((button) => {
					if (release.sha256) {
						button.setAttribute('data-copy', release.sha256)
						button.hidden = false
					} else {
						button.hidden = true
					}
				})

				const fallbackUrl = `/api/launcher/site-update/file?id=${encodeURIComponent(release.id)}&sha=${encodeURIComponent(release.sha256 || '')}`
				let downloadUrl = fallbackUrl
				try {
					const parsed = new URL(release.downloadUrl, window.location.origin)
					if (parsed.origin === window.location.origin) downloadUrl = parsed.pathname + parsed.search
				} catch {
					downloadUrl = fallbackUrl
				}
				document.querySelectorAll('[data-installer-download]').forEach((link) => {
					link.href = downloadUrl
					link.hidden = false
					link.removeAttribute('aria-disabled')
				})

				document.querySelectorAll('[data-installer-note]').forEach((note) => {
					note.textContent = release.notes
						? String(release.notes)
						: 'Kurulum dosyası dijital sertifikayla imzalanmadıysa Windows “bilinmeyen yayıncı” uyarısı gösterebilir. İndirdiğin dosyanın SHA-256 özetini yukarıdaki değerle karşılaştırabilirsin.'
				})
				return release
			} catch {
				document.querySelectorAll('[data-installer]').forEach((node) => {
					node.textContent = '—'
				})
				document.querySelectorAll('[data-installer-copy]').forEach((button) => {
					button.hidden = true
				})
				document.querySelectorAll('[data-installer-download]').forEach((link) => {
					link.href = '/indir/'
					link.hidden = false
				})
				document.querySelectorAll('[data-installer-note]').forEach((note) => {
					note.textContent = 'Güncel kurulum bilgisi şu an alınamıyor. Lütfen biraz sonra tekrar dene.'
				})
				return null
			}
		})()
		return installerPromise
	}

	void loadInstaller()

	/* ---------- lightbox (galeri) ---------- */

	const lightbox = document.getElementById('lightbox')
	if (lightbox && typeof lightbox.showModal === 'function') {
		const lightboxImg = document.getElementById('lightboxImg')
		const lightboxTitle = document.getElementById('lightboxTitle')
		const lightboxDesc = document.getElementById('lightboxDesc')

		document.addEventListener('click', (event) => {
			const shot = event.target.closest('[data-shot]')
			if (!shot) return
			const img = shot.querySelector('img')
			const src = shot.getAttribute('data-src') || img?.getAttribute('src')
			if (!src) return
			lightboxImg.src = src
			lightboxImg.alt = shot.getAttribute('data-title') || img?.alt || ''
			if (lightboxTitle) lightboxTitle.textContent = shot.getAttribute('data-title') || ''
			if (lightboxDesc) lightboxDesc.textContent = shot.getAttribute('data-desc') || ''
			lightbox.showModal()
			document.body.classList.add('has-lock')
		})

		const closeLightbox = () => {
			if (lightbox.open) lightbox.close()
		}
		lightbox.addEventListener('close', () => {
			document.body.classList.remove('has-lock')
			if (lightboxImg) lightboxImg.removeAttribute('src')
		})
		lightbox.addEventListener('click', (event) => {
			if (event.target === lightbox) closeLightbox()
		})
		lightbox.querySelector('[data-lightbox-close]')?.addEventListener('click', closeLightbox)
	}

	/* ---------- görünür olunca açılma ---------- */

	const revealNodes = Array.from(document.querySelectorAll('.reveal'))
	if (revealNodes.length) {
		if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			const observer = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						if (!entry.isIntersecting) continue
						entry.target.classList.add('is-in')
						observer.unobserve(entry.target)
					}
				},
				{ rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
			)
			revealNodes.forEach((node) => observer.observe(node))
			window.setTimeout(() => revealNodes.forEach((node) => node.classList.add('is-in')), 2500)
		} else {
			revealNodes.forEach((node) => node.classList.add('is-in'))
		}
	}

	/* ---------- ekip görselleri: yüklenemezse baş harfe dön ---------- */

	document.querySelectorAll('img[data-fallback-initial]').forEach((img) => {
		const fallback = img.parentElement?.querySelector('.team-avatar-fallback')
		if (!fallback) return
		const showFallback = () => {
			img.hidden = true
			fallback.hidden = false
		}
		img.addEventListener('error', showFallback)
		if (img.complete && img.naturalWidth === 0) showFallback()
	})

	/* ---------- sayfa görüntüleme (analitik, best-effort) ---------- */

	;(function trackPageView() {
		try {
			let path = window.location.pathname || '/'
			if (path.endsWith('/index.html')) path = path.slice(0, -'index.html'.length)
			// Panel, hesap ve API sayfaları analitikte sayılmaz.
			if (/^\/(admin|hesap|api)(\/|$)/.test(path)) return
			fetch('/api/track', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ path, referrer: document.referrer || null }),
				credentials: 'same-origin',
				keepalive: true,
			}).catch(() => {})
		} catch {
			/* analitik engellenirse sayfa çalışmaya devam eder */
		}
	})()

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
		loadInstaller,
	}
})()
