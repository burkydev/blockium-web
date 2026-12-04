'use strict'

/**
 * Renders published announcements on the landing page. The section stays
 * hidden when there is nothing to show, so an empty site has no dead heading.
 * Long feeds collapse behind a "tümünü göster" toggle instead of pushing the
 * download section far down the page.
 */
const section = document.getElementById('duyurular')
const list = document.getElementById('announceList')
const VISIBLE = 3

function formatDate(seconds) {
	if (!seconds) return ''
	return new Date(seconds * 1000).toLocaleDateString('tr-TR', { dateStyle: 'long' })
}

function buildEntry(item) {
	const entry = document.createElement('li')
	entry.className = 'announce'

	const top = document.createElement('div')
	top.className = 'announce-top'
	const title = document.createElement('h3')
	title.textContent = item.title
	const date = document.createElement('time')
	date.dateTime = new Date(item.createdAt * 1000).toISOString()
	date.textContent = formatDate(item.createdAt)
	top.appendChild(title)
	top.appendChild(date)

	const body = document.createElement('p')
	body.textContent = item.body

	entry.appendChild(top)
	entry.appendChild(body)
	return entry
}

async function load() {
	if (!section || !list) return

	try {
		const response = await fetch('/api/announcements', { credentials: 'same-origin' })
		if (!response.ok) return
		const data = await response.json()
		const items = data.announcements || []
		if (!items.length) return

		list.replaceChildren(...items.map(buildEntry))
		section.hidden = false

		if (items.length > VISIBLE) {
			for (const entry of [...list.children].slice(VISIBLE)) {
				entry.classList.add('announce--extra')
				entry.hidden = true
			}

			const more = document.createElement('button')
			more.type = 'button'
			more.className = 'announce-more'
			more.textContent = `Tüm duyurular (${items.length})`
			more.addEventListener('click', () => {
				const expanded = more.getAttribute('aria-expanded') === 'true'
				for (const entry of list.querySelectorAll('.announce--extra')) {
					entry.hidden = expanded
				}
				more.setAttribute('aria-expanded', String(!expanded))
				more.textContent = expanded ? `Tüm duyurular (${items.length})` : 'Daha az göster'
			})
			more.setAttribute('aria-expanded', 'false')
			list.after(more)
		}

		const nav = document.getElementById('nav')
		if (nav && !nav.querySelector('a[href="#duyurular"]')) {
			const link = document.createElement('a')
			link.href = '#duyurular'
			link.textContent = 'Duyurular'
			nav.appendChild(link)
		}
	} catch {
		// The landing page works without announcements.
	}
}

void load()
