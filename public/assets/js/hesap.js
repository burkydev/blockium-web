'use strict'

/**
 * Account page: profile summary, cape gallery and cape selection.
 * The session cookie is HttpOnly, so identity always comes from /api/me.
 */
const gate = document.getElementById('gate')
const panel = document.getElementById('panel')
const capeGrid = document.getElementById('capeGrid')
const capesEmpty = document.getElementById('capesEmpty')
const capeStatus = document.getElementById('capeStatus')
const clearCapeButton = document.getElementById('clearCape')

let viewer = null
let selectedCapeId = null
let busy = false

function initialFor(name) {
	const parts = String(name || '?')
		.trim()
		.split(/[\s._-]+/)
		.filter(Boolean)
	if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase()
	return String(name || '?').trim().slice(0, 1).toUpperCase() || '?'
}

function formatDate(seconds) {
	if (!seconds) return ''
	return new Date(seconds * 1000).toLocaleDateString('tr-TR', { dateStyle: 'long' })
}

function setStatus(message, isError = false) {
	capeStatus.textContent = message || ''
	capeStatus.classList.toggle('is-error', Boolean(isError))
}

function renderProfile(user) {
	const name = user.globalName || user.username
	document.getElementById('displayName').textContent = name
	document.getElementById('handle').textContent = `@${user.username}`

	const tagHost = document.getElementById('displayTags')
	if (tagHost) {
		tagHost.replaceChildren()
		for (const tag of Array.isArray(user.tags) ? user.tags : []) {
			const label = String(tag?.label || '').trim()
			if (!label) continue
			const color = String(tag?.color || 'gold').toLowerCase()
			const pill = document.createElement('span')
			pill.className = `account-tag account-tag--${/^[a-z]+$/.test(color) ? color : 'gold'}`
			pill.textContent = label
			tagHost.appendChild(pill)
		}
		tagHost.hidden = tagHost.childElementCount === 0
	}
	document.getElementById('joinedAt').textContent = user.createdAt
		? `${formatDate(user.createdAt)} tarihinden beri`
		: ''

	const badge = document.getElementById('statusBadge')
	badge.textContent = user.banned ? 'Yasaklı' : 'Aktif'
	badge.className = `badge ${user.banned ? 'badge--banned' : 'badge--ok'}`

	const adminLink = document.getElementById('adminLink')
	if (adminLink) adminLink.hidden = !user.admin

	const image = document.getElementById('avatar')
	const fallback = document.getElementById('avatarFallback')
	const showFallback = () => {
		image.hidden = true
		image.removeAttribute('src')
		fallback.textContent = initialFor(name)
		fallback.hidden = false
	}

	if (user.avatarUrl) {
		image.onerror = showFallback
		fallback.hidden = true
		image.src = user.avatarUrl
		image.hidden = false
	} else {
		showFallback()
	}
}

function renderCapes(capes) {
	capeGrid.replaceChildren(
		...capes.map((cape) => {
			const item = document.createElement('li')
			item.className = `cape-card${cape.equipped ? ' is-equipped' : ''}`

			const button = document.createElement('button')
			button.type = 'button'
			button.className = 'cape-pick'
			button.dataset.capeId = String(cape.id)
			button.setAttribute('aria-pressed', String(Boolean(cape.equipped)))
			button.setAttribute(
				'aria-label',
				`${cape.name} pelerinini ${cape.equipped ? 'çıkar' : 'kuşan'}`,
			)

			const preview = document.createElement('span')
			preview.className = 'cape-preview'
			const crop = document.createElement('span')
			crop.className = 'cape-crop'
			const image = document.createElement('img')
			image.src = cape.url
			image.alt = ''
			image.loading = 'lazy'
			crop.appendChild(image)
			if (window.BlockiumCapes) {
				window.BlockiumCapes.applyToImage(image, {
					width: cape.width,
					height: cape.height,
					crop: cape.crop,
				})
			}
			preview.appendChild(crop)

			const label = document.createElement('span')
			label.className = 'cape-name'
			label.appendChild(document.createTextNode(cape.name))
			if (cape.equipped) {
				const check = document.createElement('span')
				check.className = 'cape-check'
				check.textContent = 'Kuşanıldı'
				label.appendChild(check)
			}

			button.appendChild(preview)
			button.appendChild(label)
			button.addEventListener('click', () => equip(cape))
			item.appendChild(button)
			return item
		}),
	)

	capesEmpty.hidden = capes.length > 0
	clearCapeButton.hidden = selectedCapeId === null
}

async function equip(cape) {
	if (busy) return
	const nextId = cape.equipped ? null : cape.id
	busy = true
	setStatus('Kaydediliyor…')

	try {
		const response = await fetch('/api/capes', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ capeId: nextId }),
		})
		const data = await response.json().catch(() => ({}))
		if (!response.ok) throw new Error(data.error || 'Pelerin kaydedilemedi.')

		selectedCapeId = nextId
		await loadCapes()
		setStatus(nextId === null ? 'Pelerin çıkarıldı.' : `“${cape.name}” kuşanıldı.`)
	} catch (error) {
		setStatus(error.message, true)
	} finally {
		busy = false
	}
}

async function loadCapes() {
	const response = await fetch('/api/capes', { credentials: 'same-origin' })
	if (!response.ok) throw new Error('Pelerinler yüklenemedi.')

	const data = await response.json()
	const capes = data.capes || []
	const equipped = capes.find((cape) => cape.equipped)
	selectedCapeId = equipped ? equipped.id : null
	renderCapes(capes)
}

async function boot() {
	let user = null
	try {
		const response = await fetch('/api/me', { credentials: 'same-origin' })
		const data = response.ok ? await response.json() : {}
		user = data.user
	} catch {
		user = null
	}

	viewer = user

	if (!user) {
		gate.hidden = false
		panel.hidden = true
		return
	}

	gate.hidden = true
	panel.hidden = false
	renderProfile(user)

	try {
		await loadCapes()
	} catch (error) {
		setStatus(error.message, true)
		capesEmpty.hidden = false
	}
}

clearCapeButton?.addEventListener('click', async () => {
	if (busy) return
	busy = true
	try {
		const response = await fetch('/api/capes', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ capeId: null }),
		})
		const data = await response.json().catch(() => ({}))
		if (!response.ok) throw new Error(data.error || 'Pelerin çıkarılamadı.')
		selectedCapeId = null
		await loadCapes()
		setStatus('Pelerin çıkarıldı.')
	} catch (error) {
		setStatus(error.message, true)
	} finally {
		busy = false
	}
})

document.getElementById('logout')?.addEventListener('click', async () => {
	await fetch('/api/me', { method: 'DELETE', credentials: 'same-origin' }).catch(() => {})
	window.location.href = '/'
})

void boot()
