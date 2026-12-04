'use strict'

/**
 * Admin panel client. Every request goes through /api/admin, which re-checks the
 * signed-in Discord ID on the server; hiding the button here is only cosmetic.
 */
const gate = document.getElementById('gate')
const panel = document.getElementById('panel')
const statGrid = document.getElementById('statGrid')
const recentRows = document.getElementById('recentRows')
const userRows = document.getElementById('userRows')
const memberRows = document.getElementById('memberRows')
const announceRows = document.getElementById('announceRows')
const auditRows = document.getElementById('auditRows')
const discordHint = document.getElementById('discordHint')
const viewTitle = document.getElementById('viewTitle')
const viewSubtitle = document.getElementById('viewSubtitle')

const titles = {
	overview: ['Genel', 'Sunucu tarafında yetki her istekte yeniden doğrulanır.'],
	users: ['Kullanıcılar', 'Yasakla, yasağı kaldır veya oturumları sonlandır.'],
	discord: ['Discord', 'Sunucu üyeleri, bot token üzerinden canlı çekilir.'],
	announcements: ['Duyurular', 'Siteye yayınlanan duyurular.'],
	audit: ['Kayıtlar', 'Yönetici işlemlerinin denetim kaydı.'],
}

let currentView = 'overview'

function el(tag, className, text) {
	const node = document.createElement(tag)
	if (className) node.className = className
	if (text !== undefined) node.textContent = text
	return node
}

function toast(message, isError = false) {
	const node = el('div', `admin-toast${isError ? ' admin-toast--error' : ''}`, message)
	document.body.appendChild(node)
	setTimeout(() => node.remove(), 3200)
}

function formatDate(seconds) {
	if (!seconds) return '—'
	return new Date(seconds * 1000).toLocaleString('tr-TR', {
		dateStyle: 'short',
		timeStyle: 'short',
	})
}

function initialFor(name) {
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

function memberCell(user) {
	const wrap = el('span', 'member')
	const slot = el('span', 'member-avatar')
	const avatar = el('img')
	avatar.alt = ''
	avatar.loading = 'lazy'
	avatar.width = 26
	avatar.height = 26
	const fallback = el('span', 'member-avatar-fallback', initialFor(user.globalName || user.username))
	fallback.hidden = true

	const showFallback = () => {
		avatar.hidden = true
		avatar.removeAttribute('src')
		fallback.hidden = false
	}

	if (user.avatarUrl) {
		avatar.onerror = showFallback
		avatar.src = user.avatarUrl
	} else {
		showFallback()
	}

	slot.appendChild(avatar)
	slot.appendChild(fallback)
	wrap.appendChild(slot)
	const text = el('span')
	text.appendChild(el('strong', null, user.globalName || user.username || 'Bilinmeyen'))
	if (user.username && user.globalName) text.appendChild(el('small', null, ` @${user.username}`))
	wrap.appendChild(text)
	return wrap
}

async function api(path, options = {}) {
	const response = await fetch(path, {
		credentials: 'same-origin',
		headers: { 'content-type': 'application/json' },
		...options,
	})
	const data = await response.json().catch(() => ({}))
	if (!response.ok) {
		const error = new Error(data.error || 'İstek başarısız.')
		error.status = response.status
		throw error
	}
	return data
}

async function loadViewer() {
	const data = await api('/api/me')
	return data.user
}

function showGate() {
	if (gate) gate.hidden = false
	if (panel) panel.hidden = true
}

async function boot() {
	let viewer
	try {
		viewer = await loadViewer()
	} catch {
		showGate()
		return
	}

	if (!viewer?.admin) {
		showGate()
		return
	}

	if (gate) gate.hidden = true
	if (panel) panel.hidden = false

	const name = viewer.globalName || viewer.username
	const nameNode = document.getElementById('accountName')
	if (nameNode) nameNode.textContent = name

	const avatar = document.getElementById('accountAvatar')
	const avatarFallback = document.getElementById('accountAvatarFallback')
	const showAvatarFallback = () => {
		if (!avatar) return
		avatar.hidden = true
		avatar.removeAttribute('src')
		if (avatarFallback) {
			avatarFallback.textContent = initialFor(name)
			avatarFallback.hidden = false
		}
	}

	if (avatar && viewer.avatarUrl) {
		avatar.onerror = showAvatarFallback
		if (avatarFallback) avatarFallback.hidden = true
		avatar.src = viewer.avatarUrl
		avatar.hidden = false
	} else {
		showAvatarFallback()
	}

	await switchView('overview')
}

async function switchView(view) {
	currentView = view
	for (const tab of document.querySelectorAll('.nav-tab')) {
		tab.classList.toggle('is-current', tab.dataset.view === view)
	}
	for (const section of document.querySelectorAll('.admin-view')) {
		section.hidden = section.dataset.view !== view
	}

	const [title, subtitle] = titles[view] || ['Genel', '']
	if (viewTitle) viewTitle.textContent = title
	if (viewSubtitle) viewSubtitle.textContent = subtitle

	try {
		if (view === 'overview') await loadOverview()
		if (view === 'users') await loadUsers()
		if (view === 'discord') await loadDiscord()
		if (view === 'announcements') await loadAnnouncements()
		if (view === 'audit') await loadAudit()
	} catch (error) {
		if (error.status === 401 || error.status === 403) showGate()
		else toast(error.message, true)
	}
}

async function loadOverview() {
	const data = await api('/api/admin?view=overview')
	const labels = [
		['Toplam kullanıcı', data.stats.users],
		['Aktif oturum', data.stats.activeSessions],
		['Yasaklı', data.stats.banned],
		['Duyuru', data.stats.announcements],
	]
	statGrid.replaceChildren(
		...labels.map(([label, value]) => {
			const card = el('div', 'stat')
			card.appendChild(el('span', null, label))
			card.appendChild(el('strong', null, String(value)))
			return card
		}),
	)

	recentRows.replaceChildren(
		...data.recent.map((user) => {
			const row = el('tr')
			const cell = el('td')
			cell.appendChild(memberCell(user))
			row.appendChild(cell)
			row.appendChild(el('td', null, user.id))
			row.appendChild(el('td', null, formatDate(user.lastLoginAt)))
			return row
		}),
	)

	if (!data.recent.length) {
		recentRows.appendChild(emptyRow(3))
	}
}

async function loadUsers(query = '') {
	const suffix = query ? `&q=${encodeURIComponent(query)}` : ''
	const data = await api(`/api/admin?view=users${suffix}`)

	userRows.replaceChildren(
		...data.users.map((user) => {
			const row = el('tr')
			const cell = el('td')
			cell.appendChild(memberCell(user))
			row.appendChild(cell)
			row.appendChild(el('td', null, user.id))

			const status = el('td')
			status.appendChild(
				el(
					'span',
					`badge ${user.banned ? 'badge--banned' : 'badge--ok'}`,
					user.banned ? 'Yasaklı' : 'Aktif',
				),
			)
			row.appendChild(status)

			const actions = el('td')
			const group = el('div', 'row-actions')

			const banButton = el(
				'button',
				'btn btn--ghost btn--tiny',
				user.banned ? 'Yasağı kaldır' : 'Yasakla',
			)
			banButton.type = 'button'
			banButton.addEventListener('click', () => toggleBan(user, banButton))
			group.appendChild(banButton)

			const killButton = el('button', 'btn btn--ghost btn--tiny', 'Oturumları kes')
			killButton.type = 'button'
			killButton.addEventListener('click', () => killSessions(user, killButton))
			group.appendChild(killButton)

			actions.appendChild(group)
			row.appendChild(actions)
			return row
		}),
	)

	if (!data.users.length) userRows.appendChild(emptyRow(4))
}

async function toggleBan(user, button) {
	const reason = user.banned ? null : window.prompt('Yasak gerekçesi (opsiyonel):', '')
	if (!user.banned && reason === null) return

	button.disabled = true
	try {
		await api('/api/admin', {
			method: 'POST',
			body: JSON.stringify({
				action: user.banned ? 'unban' : 'ban',
				discordId: user.id,
				reason,
			}),
		})
		toast(user.banned ? 'Yasak kaldırıldı.' : 'Kullanıcı yasaklandı.')
		await loadUsers(document.getElementById('userQuery')?.value || '')
	} catch (error) {
		toast(error.message, true)
	} finally {
		button.disabled = false
	}
}

async function killSessions(user, button) {
	button.disabled = true
	try {
		await api('/api/admin', {
			method: 'POST',
			body: JSON.stringify({ action: 'kill-sessions', discordId: user.id }),
		})
		toast('Oturumlar sonlandırıldı.')
	} catch (error) {
		toast(error.message, true)
	} finally {
		button.disabled = false
	}
}

async function loadDiscord() {
	const data = await api('/api/admin?view=discord')

	if (discordHint) {
		if (!data.configured) {
			discordHint.textContent =
				'Discord bot bağlı değil. DISCORD_BOT_TOKEN ve DISCORD_GUILD_ID tanımlandığında üye listesi burada görünür.'
		} else if (data.error) {
			discordHint.textContent = `Discord hatası: ${data.error}`
		} else {
			discordHint.textContent = `${data.guild.name} · ${data.guild.memberCount} üye`
		}
	}

	memberRows.replaceChildren(
		...(data.members || []).map((member) => {
			const row = el('tr')
			const cell = el('td')
			cell.appendChild(memberCell({ ...member, avatarUrl: memberAvatar(member) }))
			row.appendChild(cell)
			row.appendChild(el('td', null, member.id))
			row.appendChild(el('td', null, member.joinedAt ? formatDate(Date.parse(member.joinedAt) / 1000) : '—'))
			return row
		}),
	)

	if (!(data.members || []).length) memberRows.appendChild(emptyRow(3))
}

function memberAvatar(member) {
	if (!member.avatar) return null
	const animated = member.avatar.startsWith('a_')
	return `https://cdn.discordapp.com/avatars/${member.id}/${member.avatar}.${animated ? 'gif' : 'png'}?size=64`
}

async function loadAnnouncements() {
	const data = await api('/api/admin?view=announcements')

	announceRows.replaceChildren(
		...data.announcements.map((item) => {
			const row = el('tr')
			row.appendChild(el('td', null, item.title))
			row.appendChild(el('td', null, item.created_by))
			row.appendChild(el('td', null, formatDate(item.created_at)))

			const actions = el('td')
			const remove = el('button', 'btn btn--ghost btn--tiny', 'Sil')
			remove.type = 'button'
			remove.addEventListener('click', async () => {
				remove.disabled = true
				try {
					await api('/api/admin', {
						method: 'POST',
						body: JSON.stringify({ action: 'delete-announcement', id: item.id }),
					})
					toast('Duyuru silindi.')
					await loadAnnouncements()
				} catch (error) {
					toast(error.message, true)
					remove.disabled = false
				}
			})
			actions.appendChild(remove)
			row.appendChild(actions)
			return row
		}),
	)

	if (!data.announcements.length) announceRows.appendChild(emptyRow(4))
}

async function loadAudit() {
	const data = await api('/api/admin?view=audit')

	auditRows.replaceChildren(
		...data.entries.map((entry) => {
			const row = el('tr')
			row.appendChild(el('td', null, formatDate(entry.created_at)))
			row.appendChild(el('td', null, entry.actor_discord_id))
			row.appendChild(el('td', null, entry.action))
			row.appendChild(el('td', null, entry.target || '—'))
			return row
		}),
	)

	if (!data.entries.length) auditRows.appendChild(emptyRow(4))
}

function emptyRow(columns) {
	const row = el('tr')
	const cell = el('td', 'admin-empty', 'Kayıt yok.')
	cell.colSpan = columns
	row.appendChild(cell)
	return row
}

for (const tab of document.querySelectorAll('.nav-tab')) {
	tab.addEventListener('click', () => switchView(tab.dataset.view))
}

document.getElementById('refresh')?.addEventListener('click', () => switchView(currentView))

document.getElementById('userSearch')?.addEventListener('submit', async (event) => {
	event.preventDefault()
	try {
		await loadUsers(document.getElementById('userQuery')?.value || '')
	} catch (error) {
		toast(error.message, true)
	}
})

document.getElementById('announceForm')?.addEventListener('submit', async (event) => {
	event.preventDefault()
	const title = document.getElementById('announceTitle')
	const body = document.getElementById('announceBody')
	const button = event.target.querySelector('button[type="submit"]')
	button.disabled = true
	try {
		await api('/api/admin', {
			method: 'POST',
			body: JSON.stringify({ action: 'announce', title: title.value, body: body.value }),
		})
		title.value = ''
		body.value = ''
		toast('Duyuru yayınlandı.')
		await loadAnnouncements()
	} catch (error) {
		toast(error.message, true)
	} finally {
		button.disabled = false
	}
})

const accountButton = document.getElementById('accountButton')
const accountMenu = document.getElementById('accountMenu')

accountButton?.addEventListener('click', (event) => {
	event.stopPropagation()
	if (!accountMenu) return
	accountMenu.hidden = !accountMenu.hidden
	accountButton.setAttribute('aria-expanded', String(!accountMenu.hidden))
})

document.addEventListener('click', (event) => {
	if (accountMenu && !accountMenu.hidden && !accountMenu.contains(event.target)) {
		accountMenu.hidden = true
		accountButton?.setAttribute('aria-expanded', 'false')
	}
})

document.getElementById('accountLogout')?.addEventListener('click', async () => {
	await fetch('/api/me', { method: 'DELETE', credentials: 'same-origin' }).catch(() => {})
	window.location.href = '/'
})

void boot()
