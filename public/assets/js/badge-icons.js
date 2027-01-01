'use strict'

/**
 * Blockium rozet ikonları. Hazır emoji yerine özel çizilmiş SVG ikonlar
 * döndürür; "Blockium Geliştiricisi" rozeti şeffaf arka planlı Blockium
 * logosunu kullanır. Tüm düğümler DOM API ile oluşturulur (CSP uyumlu).
 */
;(() => {
	const SVG_NS = 'http://www.w3.org/2000/svg'
	const LOGO_SRC = '/assets/img/logo-128.png'

	function svgIcon(icon, paths) {
		const svg = document.createElementNS(SVG_NS, 'svg')
		svg.setAttribute('viewBox', '0 0 24 24')
		svg.setAttribute('class', `badge-icon badge-icon-svg badge-icon-${icon}`)
		svg.setAttribute('fill', 'none')
		svg.setAttribute('stroke', 'currentColor')
		svg.setAttribute('stroke-width', '1.8')
		svg.setAttribute('stroke-linecap', 'round')
		svg.setAttribute('stroke-linejoin', 'round')
		svg.setAttribute('aria-hidden', 'true')
		svg.setAttribute('focusable', 'false')
		for (const item of paths) {
			if (typeof item === 'string') {
				const path = document.createElementNS(SVG_NS, 'path')
				path.setAttribute('d', item)
				svg.appendChild(path)
				continue
			}
			const shape = document.createElementNS(SVG_NS, item.tag || 'circle')
			for (const [key, value] of Object.entries(item)) {
				if (key !== 'tag') shape.setAttribute(key, String(value))
			}
			svg.appendChild(shape)
		}
		return svg
	}

	function logoIcon(icon) {
		const img = document.createElement('img')
		img.setAttribute('src', LOGO_SRC)
		img.setAttribute('alt', '')
		img.setAttribute('width', '28')
		img.setAttribute('height', '28')
		img.setAttribute('class', `badge-icon badge-icon-img badge-icon-${icon}`)
		img.setAttribute('aria-hidden', 'true')
		img.setAttribute('draggable', 'false')
		img.setAttribute('decoding', 'async')
		return img
	}

	const ICONS = {
		blockium: logoIcon,
		crown: logoIcon,
		star: (icon) =>
			svgIcon(icon, [
				'M12 2.8l2.8 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17.1l-5.6 2.9 1.1-6.2L2.9 9.4l6.3-.9L12 2.8Z',
			]),
		ticket: (icon) =>
			svgIcon(icon, [
				'M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5v2a2.5 2.5 0 0 0 0 5v2a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5v-2a2.5 2.5 0 0 0 0-5v-2Z',
				'M14.5 7v1.4M14.5 11.3v1.4M14.5 15.6V17',
			]),
		fire: (icon) =>
			svgIcon(icon, [
				'M12 2.8c.9 3 3.7 4.4 4.8 7.5 1.6 4.5-1.2 10.9-4.8 10.9s-6.4-6.4-4.8-10.9c.5 1.6 1.4 2.7 2.5 3.4.1-4.1 1.2-7.3 2.3-10.9Z',
				'M12 13.2c.1 1.9-2.1 2.5-2.1 4.5a2.1 2.1 0 0 0 4.2 0c0-2-2.2-2.6-2.1-4.5Z',
			]),
		flame: (icon) =>
			svgIcon(icon, [
				'M12 2.5c.6 2.5 2.1 3.8 3.5 5.6 1.7 2.2 2.9 4.3 2.9 7.2a6.4 6.4 0 0 1-12.8 0c0-2.3 1-4 2.2-5.5.5 1.2 1.2 2 2.1 2.6.1-3.8.9-7.2 2.1-9.9Z',
				'M12 14.2c1 1.7 2.4 2.3 2.4 4a2.4 2.4 0 0 1-4.8 0c0-1.7 1.4-2.3 2.4-4Z',
			]),
		users: (icon) =>
			svgIcon(icon, [
				'M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
				'M3 20c0-3.3 2.9-6 6.5-6s6.5 2.7 6.5 6',
				'M16 4.7a3.5 3.5 0 0 1 0 6.8M17.5 14.4c2.1.8 3.5 2.8 3.5 5.6',
			]),
		megaphone: (icon) =>
			svgIcon(icon, [
				'm3 11 18-5v12L3 14v-3Z',
				'M11.6 16.8a3 3 0 1 1-5.8-1.6',
			]),
		medal: (icon) =>
			svgIcon(icon, [
				'M8.5 3 12 8l3.5-5M12 8v3',
				{ tag: 'circle', cx: '12', cy: '15.5', r: '4.5' },
			]),
	}

	function create(icon) {
		const key = String(icon || '').toLowerCase()
		const builder = ICONS[key] || ICONS.medal
		return builder(key in ICONS ? key : 'medal')
	}

	window.BlockiumBadgeIcons = Object.freeze({ create })
})()
