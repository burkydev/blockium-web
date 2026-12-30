'use strict'

/** Sürüm arşivi: /api/launcher/releases yanıtını listeler. */
;(function () {
	const B = window.Blockium
	const list = document.getElementById('releaseList')
	const count = document.querySelector('[data-release-count]')
	if (!B || !list) return

	function el(tag, className, text) {
		const node = document.createElement(tag)
		if (className) node.className = className
		if (text !== undefined && text !== null) node.textContent = text
		return node
	}

	function safeDownloadUrl(value) {
		if (typeof value !== 'string' || !value.trim()) return null
		const raw = value.trim()
		if (raw.startsWith('/') && !raw.startsWith('//')) return raw
		try {
			const url = new URL(raw)
			return url.protocol === 'https:' ? url.toString() : null
		} catch {
			return null
		}
	}

	function noteList(title, items, headingTag = 'h4') {
		if (!Array.isArray(items) || !items.length) return null
		const fragment = document.createDocumentFragment()
		fragment.appendChild(el(headingTag, null, title))
		const ul = document.createElement('ul')
		for (const item of items) ul.appendChild(el('li', null, item))
		fragment.appendChild(ul)
		return fragment
	}

	function renderRelease(release, index) {
		const details = document.createElement('details')
		details.className = 'release'
		if (index === 0) details.open = true

		const summary = document.createElement('summary')
		const head = el('span', 'release-head')
		head.appendChild(el('span', 'release-version', `v${release.version}`))
		if (index === 0) head.appendChild(el('span', 'release-latest', 'Son sürüm'))
		const meta = []
		if (release.releasedAt) meta.push(B.formatDate(release.releasedAt))
		if (release.sizeBytes) meta.push(B.formatBytes(release.sizeBytes))
		if (meta.length) head.appendChild(el('span', 'release-meta', meta.join(' · ')))
		summary.appendChild(head)

		const toggle = el('span', 'release-toggle', 'Notlar')
		summary.appendChild(toggle)
		details.appendChild(summary)

		const body = el('div', 'release-body')
		const notesCol = el('div', 'release-notes')
		notesCol.appendChild(el('h3', null, 'Değişiklikler'))

		const notes = Array.isArray(release.notes) ? release.notes : []
		const added = Array.isArray(release.added) ? release.added : []
		const fixed = Array.isArray(release.fixed) ? release.fixed : []

		if (notes.length) {
			const ul = document.createElement('ul')
			for (const note of notes) ul.appendChild(el('li', null, note))
			notesCol.appendChild(ul)
		}
		const addedBlock = noteList('Eklenenler', added)
		if (addedBlock) notesCol.appendChild(addedBlock)
		const fixedBlock = noteList('Düzeltmeler', fixed)
		if (fixedBlock) notesCol.appendChild(fixedBlock)
		if (!notes.length && !added.length && !fixed.length) {
			notesCol.appendChild(el('p', 'empty-note', 'Bu sürüm için ayrıca değişiklik notu girilmemiş.'))
		}
		body.appendChild(notesCol)

		const sideCol = el('div', 'release-side')
		sideCol.appendChild(el('h3', null, 'Dosya'))
		const dl = document.createElement('dl')

		const rowDate = document.createElement('div')
		rowDate.appendChild(el('dt', null, 'Yayın'))
		rowDate.appendChild(el('dd', null, B.formatDate(release.releasedAt)))
		dl.appendChild(rowDate)

		const rowSize = document.createElement('div')
		rowSize.appendChild(el('dt', null, 'Boyut'))
		rowSize.appendChild(el('dd', null, B.formatBytes(release.sizeBytes)))
		dl.appendChild(rowSize)

		const rowHash = document.createElement('div')
		rowHash.appendChild(el('dt', null, 'SHA-256'))
		const hashCell = el('dd', 'hash-cell')
		if (release.sha256) {
			const hash = el('code', 'hash', release.sha256)
			const copy = el('button', 'copy-btn', 'Kopyala')
			copy.type = 'button'
			copy.setAttribute('data-copy', release.sha256)
			copy.setAttribute('aria-label', `${release.version} sürümünün SHA-256 özetini kopyala`)
			hashCell.appendChild(hash)
			hashCell.appendChild(copy)
		} else {
			hashCell.textContent = 'Yayınlanmadı'
		}
		rowHash.appendChild(hashCell)
		dl.appendChild(rowHash)
		sideCol.appendChild(dl)

		const url = safeDownloadUrl(release.downloadUrl)
		if (url) {
			const link = el('a', 'btn btn--blue')
			link.href = url
			link.appendChild(document.createTextNode('Bu sürümü indir'))
			const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
			icon.setAttribute('class', 'icon')
			icon.setAttribute('aria-hidden', 'true')
			icon.setAttribute('viewBox', '0 0 24 24')
			const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
			path.setAttribute('d', 'M12 4v12m0 0 5-5m-5 5-5-5M5 20h14')
			icon.appendChild(path)
			link.appendChild(icon)
			if (/^https:\/\//i.test(url) && !url.startsWith(window.location.origin)) {
				link.setAttribute('rel', 'noopener noreferrer')
			}
			sideCol.appendChild(link)
		}

		body.appendChild(sideCol)
		details.appendChild(body)
		return details
	}

	function showError() {
		list.replaceChildren()
		const box = el('div', 'error-note')
		box.appendChild(el('p', null, 'Sürüm arşivi şu an alınamıyor. Bağlantını kontrol edip tekrar dene.'))
		const retry = el('button', 'btn btn--small', 'Tekrar dene')
		retry.type = 'button'
		retry.style.marginTop = '0.9rem'
		retry.addEventListener('click', () => void load())
		box.appendChild(retry)
		list.appendChild(box)
	}

	async function load() {
		list.replaceChildren(el('p', 'loading-note', 'Sürümler yükleniyor…'))
		if (count) count.textContent = ''
		try {
			const data = await B.fetchJsonRetry('/api/launcher/releases')
			const releases = Array.isArray(data?.releases) ? data.releases : []
			list.replaceChildren()
			if (count) count.textContent = releases.length ? `${releases.length} sürüm` : ''
			if (!releases.length) {
				list.appendChild(el('p', 'empty-note', 'Henüz yayınlanmış bir sürüm yok.'))
				return
			}
			const fragment = document.createDocumentFragment()
			releases.forEach((release, index) => fragment.appendChild(renderRelease(release, index)))
			list.appendChild(fragment)
		} catch {
			showError()
		}
	}

	void load()
})()
