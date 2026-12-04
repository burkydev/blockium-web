'use strict'

/**
 * Admin panel client. Every request goes through /api/admin, which re-checks the
 * signed-in Discord ID on the server; hiding the nav here is only cosmetic.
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
const activityChart = document.getElementById('activityChart')
const activityFeed = document.getElementById('activityFeed')
const feedEmpty = document.getElementById('feedEmpty')
const adminStatus = document.getElementById('adminStatus')

const titles = {
	overview: ['Genel Bakış', 'Blockium yönetim paneline hoş geldin.'],
	users: ['Kullanıcılar', 'Kullanıcıları görüntüle ve yönet.'],
	discord: ['Discord', 'Sunucu üyeleri, bot token üzerinden canlı çekilir.'],
	announcements: ['Duyurular', 'Kullanıcılara duyuru ve bildirim gönder.'],
	capes: ['Skin & Pelerin', 'Kullanıcılara özel skin ve pelerinler ekle.'],
	audit: ['İşlem Geçmişi', 'Yönetici işlemlerinin denetim kaydı.'],
}

const ICONS = {
	users:
		'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 15c0-3 2.7-5 6-5s6 2 6 5z',
	sessions: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1m0 2v5l3 2',
	banned: 'M8 1 15 8l-7 7-7-7zM5 8h6',
	announcements: 'M3 2h10v10l-5 2-5-2z',
	capes: 'M4 1h8v14l-4-3-4 3z',
	newUsers: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 15c0-3 2.7-5 6-5s6 2 6 5z',
}

const ACTION_LABELS = {
	ban: ['Yasakla', 'Kullanıcı yasaklandı'],
	unban: ['Yasak kaldır', 'Yasak kaldırıldı'],
	'kill-sessions': ['Oturum kes', 'Oturumlar sonlandırıldı'],
	announce: ['Duyuru', 'Duyuru yayınlandı'],
	'delete-announcement': ['Duyuru sil', 'Duyuru silindi'],
	'add-cape': ['Pelerin ekle', 'Pelerin eklendi'],
	'delete-cape': ['Pelerin sil', 'Pelerin silindi'],
}

let currentView = 'overview'

function el(tag, className, text) {
	const node = document.createElement(tag)
	if (className) node.className = className
	if (text !== undefined) node.textContent = text
	return node
}

function svgIcon(pathData) {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.setAttribute('viewBox', '0 0 16 16')
	svg.setAttribute('aria-hidden', 'true')
	const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
	path.setAttribute('d', pathData)
	svg.appendChild(path)
	return svg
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

function relativeTime(seconds) {
	if (!seconds) return '—'
	const diff = Math.floor(Date.now() / 1000) - seconds
	if (diff < 60) return 'az önce'
	if (diff < 3600) return `${Math.floor(diff / 60)} dakika önce`
	if (diff < 86400) return `${Math.floor(diff / 3600)} saat önce`
	if (diff < 30 * 86400) return `${Math.floor(diff / 86400)} gün önce`
	return new Date(seconds * 1000).toLocaleDateString('tr-TR')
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
	if (adminStatus) adminStatus.hidden = true
}

function renderSideUser(viewer) {
	const sideUser = document.getElementById('sideUser')
	const name = viewer.globalName || viewer.username
	const nameNode = document.getElementById('sideName')
	if (nameNode) nameNode.textContent = name
	if (sideUser) sideUser.hidden = false

	const avatar = document.getElementById('sideAvatar')
	const initial = document.getElementById('sideInitial')
	const showFallback = () => {
		if (avatar) {
			avatar.hidden = true
			avatar.removeAttribute('src')
		}
		if (initial) {
			initial.textContent = initialFor(name)
			initial.hidden = false
		}
	}

	if (avatar && viewer.avatarUrl) {
		avatar.onerror = showFallback
		if (initial) initial.hidden = true
		avatar.src = viewer.avatarUrl
		avatar.hidden = false
	} else {
		showFallback()
	}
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
	if (adminStatus) adminStatus.hidden = false

	renderSideUser(viewer)
	const initial = window.location.hash.replace('#', '')
	await switchView(titles[initial] ? initial : 'overview')
}

async function switchView(view) {
	currentView = view
	if (window.location.hash !== `#${view}`) {
		window.history.replaceState(null, '', `#${view}`)
	}
	for (const tab of document.querySelectorAll('.admin-nav-item')) {
		const active = tab.dataset.view === view
		tab.classList.toggle('is-current', active)
		tab.setAttribute('aria-current', active ? 'page' : 'false')
	}
	for (const section of document.querySelectorAll('.admin-view')) {
		section.hidden = section.dataset.view !== view
	}

	const [title, subtitle] = titles[view] || ['Genel Bakış', '']
	if (viewTitle) viewTitle.textContent = title
	if (viewSubtitle) viewSubtitle.textContent = subtitle

	try {
		if (view === 'overview') await loadOverview()
		if (view === 'users') await loadUsers()
		if (view === 'discord') await loadDiscord()
		if (view === 'announcements') await loadAnnouncements()
		if (view === 'capes') await loadCapes()
		if (view === 'audit') await loadAudit()
	} catch (error) {
		if (error.status === 401 || error.status === 403) showGate()
		else toast(error.message, true)
	}
}

function statCard(icon, label, value, note) {
	const card = el('div', 'stat')
	const badge = el('span', 'stat-ico')
	badge.appendChild(svgIcon(ICONS[icon] || ICONS.users))
	card.appendChild(badge)

	const body = el('div', 'stat-body')
	body.appendChild(el('span', null, label))
	body.appendChild(el('strong', null, String(value ?? 0)))
	if (note) body.appendChild(el('small', null, note))
	card.appendChild(body)
	return card
}

function renderChart(activity) {
	if (!activityChart) return

	const months = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']
	const counts = new Map(activity.map((item) => [item.month, item.count]))

	// Son 12 ayı, veri olmayan aylar sıfırla birlikte göster.
	const series = []
	const cursor = new Date()
	cursor.setUTCDate(1)
	cursor.setUTCHours(0, 0, 0, 0)
	cursor.setUTCMonth(cursor.getUTCMonth() - 11)

	for (let i = 0; i < 12; i += 1) {
		const key = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`
		series.push({ month: key, label: months[cursor.getUTCMonth()], count: counts.get(key) ?? 0 })
		cursor.setUTCMonth(cursor.getUTCMonth() + 1)
	}

	const peak = Math.max(...series.map((item) => item.count), 1)

	activityChart.replaceChildren(
		...series.map((item) => {
			const bar = el('span', 'admin-bar')
			if (item.count === peak && peak > 1) bar.dataset.peak = '1'
			const fill = el('i')
			fill.style.height = `${item.count === 0 ? 2 : Math.max((item.count / peak) * 100, 6)}%`
			if (item.count === 0) fill.style.opacity = '0.35'
			bar.appendChild(fill)
			bar.appendChild(el('b', null, item.label))
			bar.title = `${item.month}: ${item.count} kullanıcı`
			return bar
		}),
	)
}

function renderFeed(feed) {
	if (!activityFeed) return
	if (!feed.length) {
		activityFeed.replaceChildren()
		if (feedEmpty) feedEmpty.hidden = false
		return
	}
	if (feedEmpty) feedEmpty.hidden = true

	activityFeed.replaceChildren(
		...feed.map((entry) => {
			const item = el('li')
			const [label] = ACTION_LABELS[entry.action] || [entry.action]
			item.appendChild(el('span', 'feed-ico', label.slice(0, 2)))

			const text = el('p')
			text.appendChild(
				el('strong', null, entry.actor_global_name || entry.actor_username || entry.actor_discord_id),
			)
			text.appendChild(document.createTextNode(` ${label.toLowerCase()}`))
			if (entry.target) text.appendChild(document.createTextNode(` · ${entry.target}`))
			item.appendChild(text)
			item.appendChild(el('time', null, relativeTime(entry.created_at)))
			return item
		}),
	)
}

async function loadOverview() {
	const data = await api('/api/admin?view=overview')
	const stats = data.stats || {}

	statGrid.replaceChildren(
		statCard('users', 'Toplam Kullanıcı', stats.users),
		statCard('sessions', 'Aktif Oturum', stats.activeSessions),
		statCard('newUsers', 'Bu Hafta Katılan', stats.newThisWeek),
		statCard('capes', 'Pelerin', stats.capes),
		statCard('announcements', 'Duyuru', stats.announcements, stats.banned ? `${stats.banned} yasaklı hesap` : ''),
	)

	renderChart(data.activity || [])
	renderFeed(data.feed || [])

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

			const actions = el('td', 'col-actions')
			const group = el('div', 'row-actions')

			const banButton = el(
				'button',
				'admin-btn admin-btn--ghost admin-btn--tiny',
				user.banned ? 'Yasağı kaldır' : 'Yasakla',
			)
			banButton.type = 'button'
			banButton.addEventListener('click', () => toggleBan(user, banButton))
			group.appendChild(banButton)

			const killButton = el('button', 'admin-btn admin-btn--ghost admin-btn--tiny', 'Oturumları kes')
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

	const count = document.getElementById('announceCount')
	if (count) count.textContent = `${data.announcements.length} duyuru`

	announceRows.replaceChildren(
		...data.announcements.map((item) => {
			const row = el('tr')
			row.appendChild(el('td', null, item.title))
			row.appendChild(el('td', null, formatDate(item.created_at)))

			const actions = el('td', 'col-actions')
			const remove = el('button', 'admin-btn admin-btn--ghost admin-btn--tiny', 'Sil')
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

	if (!data.announcements.length) announceRows.appendChild(emptyRow(3))
}

async function loadCapes() {
	const data = await api('/api/admin?view=capes')
	const grid = document.getElementById('capeAdminGrid')
	const empty = document.getElementById('capeAdminEmpty')
	const count = document.getElementById('capeCount')
	if (!grid) return

	if (count) count.textContent = `${data.capes.length} pelerin`

	grid.replaceChildren(
		...data.capes.map((cape) => {
			const item = el('li', 'cape-admin-card')
			const preview = el('div', 'cape-admin-preview')
			const crop = el('span', 'cape-crop')
			const image = el('img')
			image.src = `/api/capes/${cape.id}.png`
			image.alt = ''
			image.loading = 'lazy'
			crop.appendChild(image)
			preview.appendChild(crop)

			const info = el('div', 'cape-admin-info')
			const text = el('span')
			text.appendChild(el('strong', null, cape.name))
			text.appendChild(el('small', null, ` · ${cape.equipped_count} kuşanma`))
			info.appendChild(text)

			const remove = el('button', 'admin-btn admin-btn--ghost admin-btn--tiny', 'Sil')
			remove.type = 'button'
			remove.addEventListener('click', async () => {
				if (!window.confirm(`“${cape.name}” pelerini silinsin mi?`)) return
				remove.disabled = true
				try {
					await api('/api/admin', {
						method: 'POST',
						body: JSON.stringify({ action: 'delete-cape', id: cape.id }),
					})
					toast('Pelerin silindi.')
					await loadCapes()
				} catch (error) {
					toast(error.message, true)
					remove.disabled = false
				}
			})
			info.appendChild(remove)

			item.appendChild(preview)
			item.appendChild(info)
			return item
		}),
	)

	if (empty) empty.hidden = data.capes.length > 0
}

async function loadAudit() {
	const data = await api('/api/admin?view=audit')

	auditRows.replaceChildren(
		...data.entries.map((entry) => {
			const row = el('tr')
			row.appendChild(el('td', null, formatDate(entry.created_at)))
			row.appendChild(el('td', null, entry.actor_discord_id))
			const [label] = ACTION_LABELS[entry.action] || []
			row.appendChild(el('td', null, label || entry.action))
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

for (const tab of document.querySelectorAll('.admin-nav-item')) {
	tab.addEventListener('click', () => switchView(tab.dataset.view))
}

for (const link of document.querySelectorAll('[data-goto]')) {
	link.addEventListener('click', () => switchView(link.dataset.goto))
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

const capeFileInput = document.getElementById('capeFile')
const capeUploadPreview = document.getElementById('capeUploadPreview')
const capeUploadImage = document.getElementById('capeUploadImage')

capeFileInput?.addEventListener('change', () => {
	const file = capeFileInput.files?.[0]
	if (!file) {
		if (capeUploadPreview) capeUploadPreview.hidden = true
		if (capeUploadImage) capeUploadImage.removeAttribute('src')
		return
	}
	const reader = new FileReader()
	reader.onload = () => {
		if (capeUploadImage) capeUploadImage.src = String(reader.result)
		if (capeUploadPreview) capeUploadPreview.hidden = false
	}
	reader.readAsDataURL(file)
})

document.getElementById('capeForm')?.addEventListener('submit', async (event) => {
	event.preventDefault()
	const name = document.getElementById('capeName')
	const file = capeFileInput?.files?.[0]
	const button = event.target.querySelector('button[type="submit"]')

	if (!file) {
		toast('Bir PNG seç.', true)
		return
	}
	if (!file.type.includes('png')) {
		toast('Dosya PNG olmalı.', true)
		return
	}
	if (file.size > 256 * 1024) {
		toast('PNG 256 KB üstüne çıkamaz.', true)
		return
	}

	button.disabled = true
	try {
		const texture = await readAsDataUrl(file)
		await api('/api/admin', {
			method: 'POST',
			body: JSON.stringify({ action: 'add-cape', name: name.value, texture }),
		})
		name.value = ''
		capeFileInput.value = ''
		if (capeUploadPreview) capeUploadPreview.hidden = true
		if (capeUploadImage) capeUploadImage.removeAttribute('src')
		toast('Pelerin eklendi.')
		await loadCapes()
	} catch (error) {
		toast(error.message, true)
	} finally {
		button.disabled = false
	}
})

function readAsDataUrl(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result))
		reader.onerror = () => reject(new Error('Dosya okunamadı.'))
		reader.readAsDataURL(file)
	})
}

void boot()
