'use strict'

/**
 * Blockium tema yöneticisi (açık / karanlık).
 * - Tercih localStorage "blockium-theme" içinde tutulur.
 * - Kayıt yoksa sistem tercihi (prefers-color-scheme) kullanılır.
 * - <html data-theme="dark|light"> özniteliğini ayarlar; CSP uyumludur (inline script yok).
 * - Sayfadaki .head-actions veya .admin-topbar-actions içine tema değiştirici ekler.
 */
;(() => {
	const STORAGE_KEY = 'blockium-theme'
	const THEME_COLORS = { light: '#F5EFE3', dark: '#0E1624' }
	const root = document.documentElement

	function readStored() {
		try {
			const value = window.localStorage.getItem(STORAGE_KEY)
			return value === 'dark' || value === 'light' ? value : null
		} catch {
			return null
		}
	}

	function storedValue() {
		return readStored()
	}

	function systemTheme() {
		try {
			return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
		} catch {
			return 'light'
		}
	}

	function currentTheme() {
		const attr = root.getAttribute('data-theme')
		if (attr === 'dark' || attr === 'light') return attr
		return storedValue() || systemTheme()
	}

	function updateMeta(theme) {
		const meta = document.querySelector('meta[name="theme-color"]')
		if (meta) meta.setAttribute('content', THEME_COLORS[theme] || THEME_COLORS.light)
		for (const button of document.querySelectorAll('[data-theme-toggle]')) {
			const next = theme === 'dark' ? 'Açık tema' : 'Karanlık tema'
			const label = `${next}ya geç`
			button.setAttribute('aria-label', label)
			button.setAttribute('title', label)
			button.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false')
			const sun = button.querySelector('[data-theme-icon="sun"]')
			const moon = button.querySelector('[data-theme-icon="moon"]')
			if (sun) sun.toggleAttribute('hidden', theme !== 'dark')
			if (moon) moon.toggleAttribute('hidden', theme === 'dark')
		}
	}

	function apply(theme) {
		const value = theme === 'dark' ? 'dark' : 'light'
		root.setAttribute('data-theme', value)
		updateMeta(value)
		return value
	}

	function set(theme) {
		const value = apply(theme)
		try {
			window.localStorage.setItem(STORAGE_KEY, value)
		} catch {
			/* depolama kapalıysa tema yalnızca bu sayfada kalır */
		}
		return value
	}

	function toggle() {
		return set(currentTheme() === 'dark' ? 'light' : 'dark')
	}

	// İlk uygulama: head'de senkron çalışır, sayfa boyanmadan önce tema hazır olur.
	apply(storedValue() || systemTheme())

	function icon(kind) {
		const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
		svg.setAttribute('viewBox', '0 0 24 24')
		svg.setAttribute('aria-hidden', 'true')
		svg.setAttribute('data-theme-icon', kind)
		svg.setAttribute('class', 'icon')
		svg.setAttribute('fill', 'none')
		svg.setAttribute('stroke', 'currentColor')
		svg.setAttribute('stroke-width', '1.8')
		svg.setAttribute('stroke-linecap', 'round')
		svg.setAttribute('stroke-linejoin', 'round')
		const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
		if (kind === 'sun') {
			path.setAttribute('d', 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m11.4 0 1.4 1.4M4.9 4.9l1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z')
		} else {
			path.setAttribute('d', 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z')
		}
		svg.appendChild(path)
		return svg
	}

	function makeButton(admin) {
		const button = document.createElement('button')
		button.type = 'button'
		button.className = admin ? 'admin-btn admin-btn--icon theme-toggle' : 'btn btn--ghost btn--sm theme-toggle'
		button.setAttribute('data-theme-toggle', '')
		button.appendChild(icon('moon'))
		button.appendChild(icon('sun'))
		button.addEventListener('click', () => {
			const next = toggle()
			document.dispatchEvent(new CustomEvent('blockium:theme', { detail: next }))
		})
		return button
	}

	function inject() {
		if (document.querySelector('[data-theme-toggle]')) {
			updateMeta(currentTheme())
			return
		}
		// Yönetim paneli: üst çubuk aksiyonları
		const adminActions = document.querySelector('.admin-topbar-actions')
		if (adminActions) {
			const btn = makeButton(true)
			adminActions.insertBefore(btn, adminActions.firstChild)
			updateMeta(currentTheme())
			return
		}
		// Site sayfaları: header aksiyonları
		const headActions = document.querySelector('.site-head .head-actions') || document.querySelector('.head-actions')
		if (headActions) {
			const btn = makeButton(false)
			headActions.insertBefore(btn, headActions.firstChild)
			updateMeta(currentTheme())
		}
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', inject, { once: true })
	} else {
		inject()
	}

	// Sistem tercihi değişirse ve kullanıcı kayıtlı tercih belirlemediyse takip et.
	try {
		const media = window.matchMedia('(prefers-color-scheme: dark)')
		const onChange = (event) => {
			if (storedValue()) return
			apply(event.matches ? 'dark' : 'light')
		}
		if (typeof media.addEventListener === 'function') media.addEventListener('change', onChange)
	} catch {
		/* matchMedia yoksa yalnızca localStorage/sistem ilk değeri kullanılır */
	}

	window.BlockiumTheme = { get: currentTheme, set, toggle, apply }
})()
