'use strict'

/* Belge sayfaları: güvenlik ve sürümler ortak betiği. */

const docReduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

function formatSize(bytes) {
	if (typeof bytes !== 'number' || bytes <= 0) return '—'
	const mb = bytes / (1024 * 1024)
	if (mb >= 1) return `${mb.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`
	return `${Math.round(bytes / 1024).toLocaleString('tr-TR')} KB`
}

function formatDay(seconds) {
	if (!seconds) return '—'
	return new Date(seconds * 1000).toLocaleDateString('tr-TR', {
		day: '2-digit',
		month: 'long',
		year: 'numeric',
	})
}

async function copyText(text, button) {
	if (!text) return false

	let ok = false
	if (navigator.clipboard && window.isSecureContext) {
		try {
			await navigator.clipboard.writeText(text)
			ok = true
		} catch {
			ok = false
		}
	}

	if (!ok) {
		const area = document.createElement('textarea')
		area.value = text
		area.setAttribute('readonly', '')
		area.style.position = 'fixed'
		area.style.top = '-1000px'
		document.body.appendChild(area)
		area.select()
		try {
			ok = document.execCommand('copy')
		} catch {
			ok = false
		}
		document.body.removeChild(area)
	}

	if (button) {
		const label = button.textContent
		button.textContent = ok ? 'Kopyalandı' : 'Olmadı'
		button.classList.toggle('is-done', ok)
		setTimeout(() => {
			button.textContent = label
			button.classList.remove('is-done')
		}, 1800)
	}

	return ok
}

document.addEventListener('click', (event) => {
	const button = event.target.closest('[data-copy]')
	if (!button) return
	event.preventDefault()
	copyText(button.dataset.copy || '', button)
})

/* ---------- içindekiler: kaydırdıkça aktif başlık ---------- */

const tocLinks = Array.from(document.querySelectorAll('.doc-toc a'))
const tocSections = tocLinks
	.map((link) => document.querySelector(link.getAttribute('href')))
	.filter(Boolean)

if ('IntersectionObserver' in window && tocSections.length) {
	const tocObserver = new IntersectionObserver(
		(entries) => {
			const visible = entries
				.filter((entry) => entry.isIntersecting)
				.sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
			if (!visible) return
			tocLinks.forEach((link) => {
				link.classList.toggle('is-current', link.getAttribute('href') === `#${visible.target.id}`)
			})
		},
		{ rootMargin: '-25% 0px -60% 0px', threshold: [0, 0.2, 0.6] },
	)
	tocSections.forEach((section) => tocObserver.observe(section))
}

/* ---------- sürüm verisi ---------- */

const latestHash = document.getElementById('latestHash')
const releaseList = document.getElementById('releaseList')

let releasesPromise = null

function loadReleases() {
	if (!releasesPromise) {
		releasesPromise = fetch('/api/launcher/releases', { headers: { accept: 'application/json' } })
			.then((response) => (response.ok ? response.json() : null))
			.catch(() => null)
	}
	return releasesPromise
}

function setText(id, value) {
	const node = document.getElementById(id)
	if (node) node.textContent = value
}

if (latestHash) {
	loadReleases().then((data) => {
		const latest = data?.latest
		if (!latest) {
			latestHash.textContent = 'Şu an alınamadı — sürümler sayfasına bak.'
			return
		}

		latestHash.textContent = latest.sha256 || 'Bu sürüm için özet yayınlanmadı.'
		const copy = document.getElementById('copyLatestHash')
		if (copy) copy.dataset.copy = latest.sha256 || ''

		setText('latestVersion', latest.version || '—')
		setText('latestSize', formatSize(latest.sizeBytes))
		setText('latestDate', formatDay(latest.releasedAt))
		setText('footVersion', `v${latest.version}`)
	})
}

if (releaseList) {
	loadReleases().then((data) => {
		const releases = data?.releases || []
		releaseList.replaceChildren()

		if (!releases.length) {
			const empty = document.createElement('p')
			empty.className = 'doc-empty'
			empty.textContent = 'Henüz yayınlanmış sürüm yok.'
			releaseList.appendChild(empty)
			return
		}

		releases.forEach((release, index) => {
			releaseList.appendChild(buildRelease(release, index === 0))
		})
		setText('releaseCount', `${releases.length} sürüm`)
		setText('footVersion', `v${releases[0].version}`)
	})
}

function buildList(title, items) {
	if (!items || !items.length) return null
	const wrap = document.createElement('div')
	const head = document.createElement('h3')
	head.textContent = title
	wrap.appendChild(head)
	const list = document.createElement('ul')
	items.forEach((item) => {
		const li = document.createElement('li')
		li.textContent = item
		list.appendChild(li)
	})
	wrap.appendChild(list)
	return wrap
}

function buildRelease(release, open) {
	const details = document.createElement('details')
	details.className = 'release'
	details.open = open

	const summary = document.createElement('summary')
	const version = document.createElement('span')
	version.className = 'release-version'
	version.textContent = `v${release.version}`
	summary.appendChild(version)

	if (open) {
		const badge = document.createElement('span')
		badge.className = 'release-badge'
		badge.textContent = 'Son sürüm'
		summary.appendChild(badge)
	}

	const date = document.createElement('span')
	date.className = 'release-date'
	date.textContent = formatDay(release.releasedAt)
	summary.appendChild(date)
	details.appendChild(summary)

	const body = document.createElement('div')
	body.className = 'release-body'

	const notes = buildList('Notlar', release.notes)
	if (notes) body.appendChild(notes)
	const added = buildList('Eklenenler', release.added)
	if (added) body.appendChild(added)
	const fixed = buildList('Düzeltmeler', release.fixed)
	if (fixed) body.appendChild(fixed)

	const actions = document.createElement('div')
	actions.className = 'release-actions'

	if (release.downloadUrl) {
		const download = document.createElement('a')
		download.className = 'btn btn--primary'
		download.href = release.downloadUrl
		download.rel = 'noopener noreferrer'
		download.textContent = 'İndir'
		actions.appendChild(download)
	}

	const size = document.createElement('span')
	size.className = 'release-size'
	size.textContent = formatSize(release.sizeBytes)
	actions.appendChild(size)

	if (release.sha256) {
		const copy = document.createElement('button')
		copy.type = 'button'
		copy.className = 'doc-copy'
		copy.dataset.copy = release.sha256
		copy.textContent = 'SHA-256 kopyala'
		actions.appendChild(copy)
	}

	body.appendChild(actions)
	details.appendChild(body)

	// Kapalı kartlarda içerik ilk boyamada görünmesin diye içerik zaten
	// <details> ile gizli; animasyon isteyenler için yumuşak açılış.
	if (!docReduceMotion) {
		details.addEventListener('toggle', () => {
			if (details.open) details.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
		})
	}

	return details
}
