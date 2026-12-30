'use strict'

/**
 * Site account widget. Sessions live in an HttpOnly cookie, so this file only
 * asks the backend who is signed in and renders that answer.
 */
const account = document.getElementById('account')
const loginButton = document.getElementById('accountLogin')
const userButton = document.getElementById('accountButton')
const menu = document.getElementById('accountMenu')
const adminLink = document.getElementById('accountAdminLink')
const logoutButton = document.getElementById('accountLogout')

let viewer = null

function initials(name) {
	const parts = String(name || '?')
		.trim()
		.split(/[\s._-]+/)
		.filter(Boolean)
	if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase()
	return String(name || '?')
		.trim()
		.slice(0, 1)
		.toUpperCase() || '?'
}

function setAvatar(image, user, fallbackId) {
	const fallback = document.getElementById(fallbackId)
	if (!image) return

	const showFallback = () => {
		image.hidden = true
		image.removeAttribute('src')
		if (fallback) {
			fallback.textContent = initials(user?.globalName || user?.username)
			fallback.hidden = false
		}
	}

	if (!user?.avatarUrl) return showFallback()

	image.onerror = showFallback
	if (fallback) fallback.hidden = true
	image.src = user.avatarUrl
	image.hidden = false
}

function renderTags(containerId, tags) {
	const container = document.getElementById(containerId)
	if (!container) return
	container.replaceChildren()
	const list = Array.isArray(tags) ? tags : []
	for (const tag of list) {
		const label = String(tag?.label || '').trim()
		if (!label) continue
		const pill = document.createElement('span')
		const color = String(tag?.color || 'gold').toLowerCase()
		pill.className = `account-tag account-tag--${/^[a-z]+$/.test(color) ? color : 'gold'}`
		pill.textContent = label
		container.appendChild(pill)
	}
	container.hidden = container.childElementCount === 0
}

function render(next) {
	viewer = next
	const signedIn = Boolean(next)

	if (loginButton) loginButton.hidden = signedIn
	if (userButton) userButton.hidden = !signedIn

	if (!signedIn) {
		if (menu) menu.hidden = true
		if (userButton) userButton.setAttribute('aria-expanded', 'false')
		renderTags('accountTags', [])
		renderTags('accountMenuTags', [])
		return
	}

	const name = next.globalName || next.username
	const nameNode = document.getElementById('accountName')
	const menuName = document.getElementById('accountMenuName')
	const handle = document.getElementById('accountMenuHandle')

	if (nameNode) nameNode.textContent = name
	if (menuName) menuName.textContent = name
	if (handle) handle.textContent = `@${next.username}`
	renderTags('accountTags', next.tags)
	renderTags('accountMenuTags', next.tags)

	setAvatar(document.getElementById('accountAvatar'), next, 'accountAvatarFallback')
	setAvatar(document.getElementById('accountMenuAvatar'), next, 'accountMenuAvatarFallback')

	if (adminLink) adminLink.hidden = !next.admin
}

async function loadViewer() {
	try {
		const response = await fetch('/api/me', { credentials: 'same-origin' })
		if (!response.ok) return render(null)
		const data = await response.json()
		render(data.user)
	} catch {
		render(null)
	}
}

function closeMenu() {
	if (!menu) return
	menu.hidden = true
	userButton?.setAttribute('aria-expanded', 'false')
}

userButton?.addEventListener('click', (event) => {
	event.stopPropagation()
	const open = menu?.hidden === false
	if (open) {
		closeMenu()
	} else if (menu) {
		menu.hidden = false
		userButton.setAttribute('aria-expanded', 'true')
	}
})

document.addEventListener('click', (event) => {
	if (menu?.hidden === false && !account?.contains(event.target)) closeMenu()
})

document.addEventListener('keydown', (event) => {
	if (event.key === 'Escape') closeMenu()
})

logoutButton?.addEventListener('click', async () => {
	logoutButton.disabled = true
	try {
		await fetch('/api/me', { method: 'DELETE', credentials: 'same-origin' })
	} finally {
		window.location.reload()
	}
})

const params = new URLSearchParams(window.location.search)
const loginResult = params.get('login')
if (loginResult) {
	const messages = {
		cancelled: 'Discord giri┼şi iptal edildi.',
		state: 'Giri┼ş do─şrulanamad─▒, tekrar dene.',
		token: 'Discord ile ba─şlant─▒ kurulamad─▒, tekrar dene.',
		profile: 'Discord profili al─▒namad─▒, tekrar dene.',
		banned: 'Bu hesap yasakland─▒.',
		unconfigured: 'Discord giri┼şi hen├╝z ayarlanmad─▒.',
	}
	if (loginResult === 'ok') showLoginNotice('Discord ile giri┼ş yap─▒ld─▒.')
	else showLoginNotice(messages[loginResult] || 'Giri┼ş tamamlanamad─▒.')
}

if (loginResult) {
	params.delete('login')
	const clean = params.toString()
	window.history.replaceState({}, '', window.location.pathname + (clean ? `?${clean}` : '') + window.location.hash)
}

function showLoginNotice(text) {
	const notice = document.createElement('div')
	notice.className = 'account-notice'
	notice.setAttribute('role', 'status')
	notice.textContent = text
	document.body.appendChild(notice)
	setTimeout(() => notice.classList.add('is-leaving'), 4200)
	setTimeout(() => notice.remove(), 5000)
}

void loadViewer()
