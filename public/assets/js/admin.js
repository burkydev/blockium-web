'use strict'

/**
 * Admin panel client. Every request goes through /api/admin, which re-checks the
 * signed-in Discord ID on the server; hiding the nav here is only cosmetic.
 */
const $ = (id) => document.getElementById(id)

const gate = $('gate')
const panel = $('panel')
const viewTitle = $('viewTitle')
const viewSubtitle = $('viewSubtitle')
const adminStatus = $('adminStatus')

const titles = {
	overview: ['Genel Bakış', 'Blockium yönetim paneline hoş geldin.'],
	analytics: ['Analitik', 'Trafik, etkinlik ve indirme verileri · gerçek kayıtlardan, saat dilimi UTC.'],
	users: ['Kullanıcılar', 'Satıra tıkla, kullanıcının tüm kayıtlarını gör.'],
	user: ['Kullanıcı detayı', 'Oturumlar, tokenler, pelerin, VIP ve denetim geçmişi.'],
	vip: ['VIP', 'Elle VIP ver, süre belirle, Discord rolünü tetikle.'],
	shop: ['Mağaza', 'Kategoriler, ürünler, görsel kırpma ve fiyatlar.'],
	membership: ['Discord üyeliği', 'Kim Discord sunucusunda, önbellek ne zaman kontrol edildi. Bilgi amaçlıdır; oyun erişimini kısıtlamaz.'],
	releases: ['Sürümler', 'Launcher sürümlerini yayınla veya taslakta tut.'],
	queue: ['Duyuru Kuyruğu', 'Discord duyurularını onayla, gönder veya iptal et.'],
	announcements: ['Site Duyuruları', 'Ana sayfada görünen duyurular.'],
	news: ['Launcher Haberleri', "Launcher'ın sol panelinde görünen haberler."],
	servers: ['Sunucular', "Launcher'daki \"Oynayabileceğin sunucular\" listesi."],
	ingame: ['Sponsor Sunucular', "Launcher'ın Sunucular sekmesinde öne çıkarılan sponsor sunucular."],
	discord: ['Discord', 'Sunucu üyeleri, bot token üzerinden canlı çekilir.'],
	capes: ['Skin & Pelerin', 'Kullanıcılara özel skin ve pelerinler ekle.'],
	audit: ['İşlem Geçmişi', 'Kim, hangi eylemi, ne zaman yaptı.'],
	health: ['Sağlık', 'Bot, sunucu, rol, kanal ve veritabanı durumu.'],
	notifications: ['Bildirimler', 'Hesap paneli bildirim merkezine duyuru veya hedefli mesaj gönder.'],
	badges: ['Rozetler', 'Rozet kataloğu, elle rozet verme ve verilen rozetler.'],
	maintenance: ['Bakım Modu', 'Siteyi geçici olarak bakım altına al ve mesajı yönet.'],
	roles: ['Roller & Yetkiler', 'v3 rol tanımları, izin matrisi, Blockium Geliştiricisi hesaplar ve rol atamaları.'],
}

/**
 * Görünüm → gerekli izin haritası. Sunucu tarafındaki VIEW_PERMISSIONS ile
 * aynıdır; burada yalnızca menü gizleme ve istenmeyen istekleri önlemek için
 * kullanılır. Asıl yetki kontrolü her zaman API'de yapılır.
 */
const VIEW_PERMISSIONS = Object.freeze({
	overview: 'dashboard',
	analytics: 'analytics',
	users: 'users',
	user: 'users',
	vip: 'vip',
	shop: 'shop',
	membership: 'membership',
	releases: 'releases',
	queue: 'content',
	announcements: 'content',
	news: 'content',
	servers: 'content',
	ingame: 'content',
	discord: 'content',
	settings: 'settings',
	capes: 'cosmetics',
	audit: 'audit',
	'site-updates': 'updates',
	'launcher-updates': 'updates',
	security: 'security',
	health: 'health',
	notifications: 'notifications',
	badges: 'badges',
	maintenance: 'maintenance',
	roles: 'roles',
})

function adminCanView(view) {
	const needed = VIEW_PERMISSIONS[view]
	if (!needed) return true
	const permissions = Array.isArray(window.AdminSession?.permissions) ? window.AdminSession.permissions : []
	return permissions.includes('*') || permissions.includes(needed)
}

function adminApplyNavPermissions() {
	for (const tab of document.querySelectorAll('.admin-nav-item[data-view]')) {
		const allowed = adminCanView(tab.dataset.view)
		tab.hidden = !allowed
		tab.disabled = !allowed
	}
	for (const section of document.querySelectorAll('.admin-view[data-view]')) {
		if (!adminCanView(section.dataset.view)) section.hidden = true
	}
}

function adminFirstAllowedView() {
	for (const view of Object.keys(titles)) {
		if (view === 'user') continue
		if (!adminCanView(view)) continue
		const tab = document.querySelector(`.admin-nav-item[data-view="${view}"]`)
		if (tab && !tab.hidden) return view
	}
	return 'overview'
}

const ICONS = {
	users: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 15c0-3 2.7-5 6-5s6 2 6 5z',
	sessions: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1m0 2v5l3 2',
	banned: 'M8 1 15 8l-7 7-7-7zM5 8h6',
	announcements: 'M3 2h10v10l-5 2-5-2z',
	capes: 'M4 1h8v14l-4-3-4 3z',
	newUsers: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 15c0-3 2.7-5 6-5s6 2 6 5z',
	queue: 'M2 2h9v2H2zM2 6h9v2H2zM2 10h6v2H2zM12 9l2 2 2-3',
	tokens: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1m0 3h.01M8 7v4',
}

const ACTION_LABELS = {
	ban: ['Yasakla', 'kullanıcı yasaklandı'],
	unban: ['Yasak kaldır', 'yasak kaldırıldı'],
	'kill-sessions': ['Oturum kes', 'oturumlar sonlandırıldı'],
	'kill-tokens': ['Token kes', 'launcher tokenleri silindi'],
	'bulk-ban': ['Toplu yasak', 'toplu yasaklama'],
	'bulk-unban': ['Toplu unban', 'toplu yasak kaldırma'],
	'bulk-kill-sessions': ['Toplu oturum kes', 'toplu oturum sonlandırma'],
	announce: ['Duyuru', 'duyuru yayınlandı'],
	'delete-announcement': ['Duyuru sil', 'duyuru silindi'],
	'news-create': ['Haber ekle', 'launcher haberi eklendi'],
	'news-update': ['Haber düzenle', 'launcher haberi güncellendi'],
	'news-delete': ['Haber sil', 'launcher haberi silindi'],
	'server-create': ['Sunucu ekle', 'launcher sunucusu eklendi'],
	'server-update': ['Sunucu düzenle', 'launcher sunucusu güncellendi'],
	'server-delete': ['Sunucu sil', 'launcher sunucusu silindi'],
	'server-sponsor': ['Sponsor sunucu', 'sponsor sunucu kaydedildi'],
	'add-cape': ['Pelerin ekle', 'pelerin eklendi'],
	'delete-cape': ['Pelerin sil', 'pelerin silindi'],
	'release-create': ['Sürüm ekle', 'yeni sürüm eklendi'],
	'release-update': ['Sürüm düzenle', 'sürüm güncellendi'],
	'release-publish': ['Sürüm yayınla', 'sürüm yayınlandı'],
	'release-unpublish': ['Sürüm taslağa al', 'sürüm taslağa alındı'],
	'release-delete': ['Sürüm sil', 'sürüm silindi'],
	'membership-refresh': ['Üyelik yenile', 'üyelik önbelleği yenilendi'],
	'vip-grant': ['VIP ver', 'VIP verildi'],
	'vip-remove': ['VIP kaldır', 'VIP kaldırıldı'],
	'vip-role-add': ['VIP rolü ver', 'Discord VIP rolü verildi'],
	'vip-role-remove': ['VIP rolü al', 'Discord VIP rolü kaldırıldı'],
	'shop-category-save': ['Kategori kaydet', 'mağaza kategorisi kaydedildi'],
	'shop-category-delete': ['Kategori sil', 'mağaza kategorisi silindi'],
	'shop-product-save': ['Ürün kaydet', 'mağaza ürünü kaydedildi'],
	'shop-product-delete': ['Ürün sil', 'mağaza ürünü silindi'],
	'queue-create': ['Kuyruğa ekle', 'duyuru taslağı oluşturuldu'],
	'queue-approve': ['Kuyruk onay', 'duyuru onaylandı'],
	'queue-cancel': ['Kuyruk iptal', 'duyuru iptal edildi'],
	'queue-send': ['Discord’a gönder', 'duyuru Discord’a gönderildi'],
	'queue-delete': ['Kuyruk sil', 'duyuru taslağı silindi'],
	'settings-save': ['Ayar kaydet', 'Discord ayarları kaydedildi'],
}

let currentView = 'overview'
let currentUserId = null
let bulkSelection = new Set()
let releaseEditing = null

/* ---------------- yardımcılar ---------------- */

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
	setTimeout(() => node.remove(), 3800)
}

function formatDate(seconds) {
	if (!seconds) return '—'
	return new Date(seconds * 1000).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })
}

function formatDay(seconds) {
	if (!seconds) return '—'
	return new Date(seconds * 1000).toLocaleDateString('tr-TR')
}

function relativeTime(seconds) {
	if (!seconds) return '—'
	const diff = Math.floor(Date.now() / 1000) - seconds
	if (diff < 60) return 'az önce'
	if (diff < 3600) return `${Math.floor(diff / 60)} dakika önce`
	if (diff < 86400) return `${Math.floor(diff / 3600)} saat önce`
	if (diff < 30 * 86400) return `${Math.floor(diff / 86400)} gün önce`
	return formatDay(seconds)
}

function formatBytes(bytes) {
	const value = Number(bytes) || 0
	if (value < 1024) return `${value} B`
	if (value < 1048576) return `${(value / 1024).toFixed(1)} KB`
	if (value < 1073741824) return `${(value / 1048576).toFixed(1)} MB`
	return `${(value / 1073741824).toFixed(2)} GB`
}

function initialFor(name) {
	const parts = String(name || '?').trim().split(/[\s._-]+/).filter(Boolean)
	if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase()
	return String(name || '?').trim().slice(0, 1).toUpperCase() || '?'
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

function badge(text, variant = 'ok') {
	return el('span', `badge badge--${variant}`, text)
}

function emptyRow(columns, message = 'Kayıt yok.') {
	const row = el('tr')
	const cell = el('td', 'admin-empty', message)
	cell.colSpan = columns
	row.appendChild(cell)
	return row
}

function healthPill(label, ok, note) {
	const wrap = el('span', `health-pill${ok ? ' is-ok' : ' is-bad'}`)
	wrap.appendChild(el('i'))
	const text = el('span')
	text.appendChild(el('strong', null, label))
	if (note) text.appendChild(el('small', null, note))
	wrap.appendChild(text)
	return wrap
}

function keyValue(rows) {
	const list = el('dl', 'kv')
	for (const [key, value] of rows) {
		list.appendChild(el('dt', null, key))
		list.appendChild(el('dd', null, value ?? '—'))
	}
	return list
}

function detailCard(title, subtitle) {
	const card = el('div', 'admin-card')
	const head = el('div', 'admin-card-head')
	const text = el('div')
	text.appendChild(el('h2', null, title))
	if (subtitle) text.appendChild(el('p', null, subtitle))
	head.appendChild(text)
	card.appendChild(head)
	return card
}

function simpleTable(headers, rows, columns) {
	const wrap = el('div', 'admin-table-wrap')
	const table = el('table', 'admin-table')
	const thead = el('thead')
	const headRow = el('tr')
	for (const label of headers) headRow.appendChild(el('th', null, label))
	thead.appendChild(headRow)
	table.appendChild(thead)
	const tbody = el('tbody')
	for (const cells of rows) {
		const tr = el('tr')
		for (const cell of cells) {
			const td = el('td')
			if (cell instanceof Node) td.appendChild(cell)
			else td.textContent = cell ?? '—'
			tr.appendChild(td)
		}
		tbody.appendChild(tr)
	}
	if (!rows.length) tbody.appendChild(emptyRow(columns ?? headers.length))
	table.appendChild(tbody)
	wrap.appendChild(table)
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

function post(body) {
	return api('/api/admin', { method: 'POST', body: JSON.stringify(body) })
}

async function busy(button, work) {
	const label = button ? button.textContent : null
	if (button) {
		button.disabled = true
		button.textContent = '…'
	}
	try {
		return await work()
	} finally {
		if (button) {
			button.disabled = false
			if (label !== null) button.textContent = label
		}
	}
}

function button(label, className, onClick) {
	const node = el('button', className, label)
	node.type = 'button'
	if (onClick) node.addEventListener('click', onClick)
	return node
}

/* ---------------- oturum ---------------- */

function showGate() {
	if (gate) gate.hidden = false
	if (panel) panel.hidden = true
	if (adminStatus) adminStatus.hidden = true
}

function renderSideUser(viewer) {
	const sideUser = $('sideUser')
	const name = viewer.globalName || viewer.username || 'Yönetici'
	const roles = Array.isArray(viewer.roles) && viewer.roles.length ? viewer.roles : viewer.admin ? ['admin'] : []
	const roleLabel = roles.includes('owner')
		? 'Blockium Geliştiricisi'
		: roles.includes('admin')
			? 'Yönetici'
			: roles[0] || 'Yönetici'
	const initialText = initialFor(name)

	if ($('sideName')) $('sideName').textContent = name
	if (sideUser) sideUser.hidden = false
	for (const id of ['topName', 'profileName']) {
		if ($(id)) $(id).textContent = name
	}
	if ($('topRole')) $('topRole').textContent = roleLabel
	if ($('profileHandle')) $('profileHandle').textContent = viewer.username ? `@${viewer.username}` : viewer.id || ''

	const roleBox = $('profileRole')
	if (roleBox) {
		roleBox.replaceChildren(
			...roles.map((role) => el('span', `admin-chip${role === 'owner' || role === 'admin' ? ' admin-chip--gold' : ''}`, role)),
		)
		if (!roles.length) roleBox.hidden = true
	}

	const pairs = [
		['sideAvatar', 'sideInitial'],
		['topAvatar', 'topInitial'],
		['profileAvatar', 'profileInitial'],
	]
	for (const [avatarId, initialId] of pairs) {
		const avatar = $(avatarId)
		const initial = $(initialId)
		const showFallback = () => {
			if (avatar) {
				avatar.hidden = true
				avatar.removeAttribute('src')
			}
			if (initial) {
				initial.textContent = initialText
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
}

function parseHash() {
	const raw = window.location.hash.replace('#', '')
	const [view, query] = raw.split('?')
	const params = new URLSearchParams(query || '')
	return { view: view || 'overview', id: params.get('id') || null }
}

async function boot() {
	let viewer
	try {
		viewer = await api('/api/me').then((data) => data.user)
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

	window.AdminSession = {
		viewer,
		permissions: Array.isArray(viewer.permissions) ? viewer.permissions : [],
	}
	adminApplyNavPermissions()
	renderSideUser(viewer)
	const initial = parseHash()
	const requested = titles[initial.view] ? initial.view : 'overview'
	const initialView = adminCanView(requested) ? requested : adminFirstAllowedView()
	await switchView(initialView, initial.id)
}

async function switchView(view, param = null) {
	if (!adminCanView(view)) {
		const fallback = adminFirstAllowedView()
		if (view !== fallback) {
			toast('Bu bölüm için yetkiniz yok.', true)
			if (fallback !== view) return switchView(fallback, null)
		}
		return false
	}
	currentView = view
	if (view === 'user') currentUserId = param || currentUserId

	const hash = view === 'user' && currentUserId ? `#user?id=${currentUserId}` : `#${view}`
	if (window.location.hash !== hash) window.history.replaceState(null, '', hash)

	for (const tab of document.querySelectorAll('.admin-nav-item')) {
		const active = tab.dataset.view === view || (view === 'user' && tab.dataset.view === 'users')
		tab.classList.toggle('is-current', active)
		tab.setAttribute('aria-current', active ? 'page' : 'false')
	}
	for (const section of document.querySelectorAll('.admin-view')) {
		section.hidden = section.dataset.view !== view
	}

	const [title, subtitle] = titles[view] || ['Genel Bakış', '']
	if (viewTitle) viewTitle.textContent = title
	if (viewSubtitle) viewSubtitle.textContent = subtitle
	if ($('crumbCurrent')) $('crumbCurrent').textContent = title

	try {
		if (view === 'overview') await loadOverview()
		if (view === 'users') await loadUsers($('userQuery')?.value || '')
		if (view === 'user') await loadUserDetail(currentUserId)
		if (view === 'vip') await loadVip()
		if (view === 'shop') await loadShop()
		if (view === 'membership') await loadMembership()
		if (view === 'releases') await loadReleases()
		if (view === 'queue') await loadQueue()
		if (view === 'announcements') await loadAnnouncements()
		if (view === 'news') await loadNews()
		if (view === 'servers') await loadServers()
		if (view === 'ingame') await loadIngameServers()
		if (view === 'discord') await loadDiscord()
		if (view === 'capes') await loadCapes()
		if (view === 'audit') await loadAudit()
		if (view === 'health') await loadHealth()
	} catch (error) {
		if (error.status === 401) showGate()
		else if (error.status === 403) toast('Bu bölüm için yetkiniz yok.', true)
		else toast(error.message, true)
	}
}

/* ---------------- genel bakış ---------------- */

function statCard(icon, label, value, note) {
	const card = el('div', 'stat')
	const badgeNode = el('span', 'stat-ico')
	badgeNode.appendChild(svgIcon(ICONS[icon] || ICONS.users))
	card.appendChild(badgeNode)
	const body = el('div', 'stat-body')
	body.appendChild(el('span', null, label))
	body.appendChild(el('strong', null, String(value ?? 0)))
	if (note) body.appendChild(el('small', null, note))
	card.appendChild(body)
	return card
}

function renderChart(activity) {
	const chart = $('activityChart')
	if (!chart) return
	const months = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']
	const counts = new Map(activity.map((item) => [item.month, item.count]))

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
	chart.replaceChildren(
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
	const list = $('activityFeed')
	const empty = $('feedEmpty')
	if (!list) return
	if (!feed.length) {
		list.replaceChildren()
		if (empty) empty.hidden = false
		return
	}
	if (empty) empty.hidden = true

	list.replaceChildren(
		...feed.map((entry) => {
			const item = el('li')
			const [label] = ACTION_LABELS[entry.action] || [entry.action]
			item.appendChild(el('span', 'feed-ico', label.slice(0, 2)))
			const text = el('p')
			text.appendChild(el('strong', null, entry.actor_global_name || entry.actor_username || entry.actor_discord_id))
			text.appendChild(document.createTextNode(` ${(ACTION_LABELS[entry.action] || [null, label])[1]}`))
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

	$('statGrid').replaceChildren(
		statCard('users', 'Toplam Kullanıcı', stats.users),
		statCard('sessions', 'Aktif Oturum', stats.activeSessions),
		statCard('tokens', 'Launcher Tokeni', stats.activeTokens),
		statCard('newUsers', 'Bu Hafta Katılan', stats.newThisWeek),
		statCard('queue', 'Kuyrukta Duyuru', stats.queue, stats.queue ? 'onay bekliyor' : 'boş'),
		statCard('banned', 'Yasaklı', stats.banned),
	)

	const badgeNode = $('queueBadge')
	if (badgeNode) {
		badgeNode.textContent = String(stats.queue ?? 0)
		badgeNode.hidden = !stats.queue
	}

	const health = data.health || {}
	const lastOk = health.lastOk
	const strip = $('overviewHealth')
	if (strip) {
		strip.replaceChildren(
			healthPill('Bot tokeni', Boolean(health.bot), health.bot ? 'tanımlı' : 'eksik'),
			healthPill('Sunucu ID', Boolean(health.guild), health.guild ? 'tanımlı' : 'eksik'),
			healthPill('Son Discord sorgusu', Boolean(lastOk), lastOk ? relativeTime(lastOk.at) : 'kayıt yok'),
		)
	}

	renderChart(data.activity || [])
	renderFeed(data.feed || [])

	$('recentRows').replaceChildren(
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
	if (!data.recent.length) $('recentRows').appendChild(emptyRow(3))
}

/* ---------------- kullanıcılar ---------------- */

function membershipBadge(member) {
	if (member === null || member === undefined) return badge('Bilinmiyor', 'muted')
	if (member) return badge('Üye', 'ok')
	return badge('Değil', 'banned')
}

function updateBulkBar() {
	const bar = $('bulkBar')
	const count = $('bulkCount')
	if (count) count.textContent = `${bulkSelection.size} seçili`
	if (bar) bar.hidden = bulkSelection.size === 0
}

function syncSelectAll() {
	const all = $('selectAllUsers')
	if (!all) return
	const boxes = [...$('userRows').querySelectorAll('input[type="checkbox"]')]
	all.checked = boxes.length > 0 && boxes.every((box) => box.checked)
	all.indeterminate = !all.checked && boxes.some((box) => box.checked)
}

async function loadUsers(query = '') {
	const suffix = query ? `&q=${encodeURIComponent(query)}` : ''
	const data = await api(`/api/admin?view=users${suffix}`)

	bulkSelection = new Set()
	updateBulkBar()

	$('userRows').replaceChildren(
		...data.users.map((user) => {
			const row = el('tr', 'is-clickable')

			const checkCell = el('td', 'col-check')
			const check = el('input')
			check.type = 'checkbox'
			check.dataset.id = user.id
			check.setAttribute('aria-label', `${user.globalName || user.username} seç`)
			check.addEventListener('click', (event) => event.stopPropagation())
			check.addEventListener('change', () => {
				if (check.checked) bulkSelection.add(user.id)
				else bulkSelection.delete(user.id)
				updateBulkBar()
				syncSelectAll()
			})
			checkCell.appendChild(check)
			row.appendChild(checkCell)

			const cell = el('td')
			cell.appendChild(memberCell(user))
			row.appendChild(cell)

			const statusCell = el('td')
			statusCell.appendChild(user.banned ? badge('Yasaklı', 'banned') : badge('Aktif', 'ok'))
			row.appendChild(statusCell)

			row.appendChild(el('td', null, String(user.sessions ?? 0)))

			const vipCell = el('td')
			vipCell.appendChild(user.vip ? badge('VIP', 'vip') : el('span', null, '—'))
			row.appendChild(vipCell)

			const membership = el('td')
			membership.appendChild(membershipBadge(user.member))
			row.appendChild(membership)

			const actions = el('td', 'col-actions')
			const group = el('div', 'row-actions')
			group.appendChild(
				button('Detay', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					event.stopPropagation()
					switchView('user', user.id)
				}),
			)
			group.appendChild(
				button(user.banned ? 'Yasağı kaldır' : 'Yasakla', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					event.stopPropagation()
					toggleBan(user, event.currentTarget)
				}),
			)
			group.appendChild(
				button('Oturumları kes', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					event.stopPropagation()
					killSessions(user, event.currentTarget)
				}),
			)
			actions.appendChild(group)
			row.appendChild(actions)

			row.addEventListener('click', () => switchView('user', user.id))
			return row
		}),
	)

	if (!data.users.length) $('userRows').appendChild(emptyRow(7, 'Kullanıcı bulunamadı.'))
	syncSelectAll()
}

async function toggleBan(user, btn) {
	const reason = user.banned ? null : window.prompt('Yasak gerekçesi (opsiyonel):', '')
	if (!user.banned && reason === null) return
	await busy(btn, async () => {
		try {
			await post({ action: user.banned ? 'unban' : 'ban', discordId: user.id, reason })
			toast(user.banned ? 'Yasak kaldırıldı.' : 'Kullanıcı yasaklandı.')
			await loadUsers($('userQuery')?.value || '')
		} catch (error) {
			toast(error.message, true)
		}
	})
}

async function killSessions(user, btn) {
	await busy(btn, async () => {
		try {
			await post({ action: 'kill-sessions', discordId: user.id })
			toast('Oturumlar sonlandırıldı.')
			await loadUsers($('userQuery')?.value || '')
		} catch (error) {
			toast(error.message, true)
		}
	})
}

async function runBulk(op, btn) {
	if (!bulkSelection.size) return
	const label = op === 'ban' ? 'yasaklamak' : op === 'unban' ? 'yasağını kaldırmak' : 'oturumlarını kesmek'
	if (!window.confirm(`${bulkSelection.size} kullanıcıyı ${label} istediğine emin misin?`)) return

	let reason = null
	if (op === 'ban') {
		reason = window.prompt('Toplu yasak gerekçesi (opsiyonel):', '')
		if (reason === null) return
	}

	await busy(btn, async () => {
		try {
			const data = await post({ action: 'bulk', op, ids: [...bulkSelection], reason })
			const extra = data.skipped?.length ? ` ${data.skipped.length} yönetici atlandı.` : ''
			toast(`${data.affected} kullanıcı için işlem tamamlandı.${extra}`)
			await loadUsers($('userQuery')?.value || '')
		} catch (error) {
			toast(error.message, true)
		}
	})
}

/* ---------------- kullanıcı detayı ---------------- */

async function loadUserDetail(id) {
	const host = $('userDetail')
	if (!host) return
	if (!id) {
		host.replaceChildren(el('p', 'admin-empty', 'Kullanıcı seçilmedi.'))
		return
	}

	host.replaceChildren(el('p', 'admin-empty', 'Yükleniyor…'))
	const data = await api(`/api/admin?view=user&id=${encodeURIComponent(id)}`)
	const user = data.user

	const header = el('div', 'admin-card user-detail-head')
	const identity = el('div', 'user-detail-identity')
	const avatarSlot = el('span', 'user-detail-avatar')
	if (user.avatarUrl) {
		const avatar = el('img')
		avatar.alt = ''
		avatar.src = user.avatarUrl
		avatarSlot.appendChild(avatar)
	} else {
		avatarSlot.appendChild(el('span', 'member-avatar-fallback', initialFor(user.globalName || user.username)))
	}
	identity.appendChild(avatarSlot)

	const identityText = el('div', 'user-detail-name')
	identityText.appendChild(el('h2', null, user.globalName || user.username))
	identityText.appendChild(el('p', null, `@${user.username} · ${user.id}`))
	const badges = el('div', 'user-detail-badges')
	badges.appendChild(user.banned ? badge('Yasaklı', 'banned') : badge('Aktif', 'ok'))
	if (data.vip?.active) badges.appendChild(badge(`VIP${data.vip.lifetime ? ' · ömür boyu' : ''}`, 'vip'))
	if (data.membership) {
		badges.appendChild(data.membership.member ? badge('Discord üyesi', 'ok') : badge('Discord üyesi değil', 'banned'))
	}
	if (data.cape) badges.appendChild(badge(`Pelerin: ${data.cape.name}`, 'muted'))
	if (data.link) badges.appendChild(badge(`Bağlı: ${data.link.blockiumId}`, 'muted'))
	identityText.appendChild(badges)
	identity.appendChild(identityText)
	header.appendChild(identity)

	const headActions = el('div', 'row-actions')
	headActions.appendChild(
		button(user.banned ? 'Yasağı kaldır' : 'Yasakla', 'admin-btn admin-btn--tiny', (event) =>
			busy(event.currentTarget, async () => {
				const reason = user.banned ? null : window.prompt('Yasak gerekçesi (opsiyonel):', '')
				if (!user.banned && reason === null) return
				try {
					await post({ action: user.banned ? 'unban' : 'ban', discordId: user.id, reason })
					toast('İşlem tamamlandı.')
					await loadUserDetail(user.id)
				} catch (error) {
					toast(error.message, true)
				}
			}),
		),
	)
	headActions.appendChild(
		button('Oturumları kes', 'admin-btn admin-btn--tiny', (event) =>
			busy(event.currentTarget, async () => {
				try {
					await post({ action: 'kill-sessions', discordId: user.id })
					toast('Oturumlar kesildi.')
					await loadUserDetail(user.id)
				} catch (error) {
					toast(error.message, true)
				}
			}),
		),
	)
	headActions.appendChild(
		button('Tokenleri sil', 'admin-btn admin-btn--tiny', (event) =>
			busy(event.currentTarget, async () => {
				if (!window.confirm('Bu kullanıcının tüm launcher tokenleri silinsin mi?')) return
				try {
					await post({ action: 'kill-user-tokens', discordId: user.id })
					toast('Tokenler silindi.')
					await loadUserDetail(user.id)
				} catch (error) {
					toast(error.message, true)
				}
			}),
		),
	)
	header.appendChild(headActions)

	const summary = detailCard('Özet')
	summary.appendChild(
		keyValue([
			['Kayıt', formatDate(user.createdAt)],
			['Son giriş', formatDate(user.lastLoginAt)],
			['Aktif oturum', String(data.counts?.sessions ?? 0)],
			['Aktif token', String(data.counts?.tokens ?? 0)],
			['Pelerin', data.cape ? data.cape.name : 'Yok'],
			['Yasak notu', user.banReason || '—'],
		]),
	)

	const vipCard = detailCard('VIP', data.vip?.active ? (data.vip.lifetime ? 'Ömür boyu' : 'Süreli') : 'Aktif VIP yok')
	if (data.vip?.active) {
		vipCard.appendChild(
			keyValue([
				['Paket', data.vip.tier || 'vip'],
				['Bitiş', data.vip.lifetime ? 'Ömür boyu' : formatDate(Math.floor((data.vip.expiresAt || 0) / 1000))],
				['Veren', data.vip.grantedBy || '—'],
				['Not', data.vip.reason || '—'],
			]),
		)
	} else {
		vipCard.appendChild(el('p', 'admin-empty', 'Bu hesapta aktif VIP yok.'))
	}
	vipCard.appendChild(
		button(data.vip?.active ? 'VIP’yi güncelle' : 'VIP ver', 'admin-btn admin-btn--tiny', () => {
			const input = $('vipUser')
			if (input) input.value = user.id
			switchView('vip')
		}),
	)

	const membershipCard = detailCard(
		'Discord üyeliği',
		data.membership ? `Son kontrol: ${relativeTime(data.membership.checkedAt)}` : 'Hiç kontrol edilmedi',
	)
	if (data.membership) {
		membershipCard.appendChild(
			keyValue([
				['Sunucuda', data.membership.member ? 'Evet' : 'Hayır'],
				['Rol', data.membership.role ? 'Var' : 'Yok'],
				['Beklemede', data.membership.pending ? 'Evet' : 'Hayır'],
				['Önbellek', data.membership.stale ? 'Bayat' : 'Taze'],
			]),
		)
	}
	membershipCard.appendChild(
		button('Discord’dan yenile', 'admin-btn admin-btn--tiny', (event) =>
			busy(event.currentTarget, async () => {
				try {
					const result = await post({ action: 'refresh-membership', discordId: user.id })
					toast(result.status?.member ? 'Sunucuda üye.' : 'Sunucuda üye değil.')
					await loadUserDetail(user.id)
				} catch (error) {
					toast(error.message, true)
				}
			}),
		),
	)

	const grid = el('div', 'admin-detail-grid')
	grid.append(summary, vipCard, membershipCard)

	const sessionsCard = detailCard('Oturumlar', `${data.sessions.length} kayıt`)
	sessionsCard.appendChild(
		simpleTable(
			['Oluşturma', 'Bitiş', 'Ülke', 'Tarayıcı'],
			data.sessions.map((session) => [
				formatDate(session.createdAt),
				session.active ? formatDate(session.expiresAt) : 'Süresi doldu',
				session.country || '—',
				session.userAgent || '—',
			]),
		),
	)

	const tokensCard = detailCard('Launcher tokenleri', `${data.tokens.length} kayıt`)
	tokensCard.appendChild(
		simpleTable(
			['Oluşturma', 'Bitiş', 'Son kullanım'],
			data.tokens.map((token) => [
				formatDate(token.createdAt),
				token.active ? formatDate(token.expiresAt) : 'Süresi doldu',
				token.lastUsedAt ? relativeTime(token.lastUsedAt) : 'Hiç',
			]),
		),
	)

	const historyCard = detailCard('Denetim geçmişi', `${data.history.length} kayıt`)
	historyCard.appendChild(
		simpleTable(
			['Tarih', 'Yönetici', 'Eylem', 'Not'],
			data.history.map((entry) => [
				formatDate(entry.created_at),
				entry.actor_discord_id,
				(ACTION_LABELS[entry.action] || [entry.action])[0],
				entry.detail || '—',
			]),
		),
	)

	host.replaceChildren(header, grid, sessionsCard, tokensCard, historyCard)
}

/* ---------------- VIP ---------------- */

async function loadVip() {
	const data = await api('/api/admin?view=vip')
	const rows = $('vipRows')
	if (!rows) return

	if ($('vipCount')) $('vipCount').textContent = `${data.entries.length} kayıt`
	if ($('vipRoleChip')) {
		$('vipRoleChip').textContent = data.roles?.vipRoleId ? `VIP rolü: ${data.roles.vipRoleId}` : 'VIP rolü ayarlanmadı'
	}

	rows.replaceChildren(
		...data.entries.map((entry) => {
			const row = el('tr')
			const userCell = el('td')
			userCell.appendChild(
				memberCell({ globalName: entry.globalName, username: entry.username, avatarUrl: entry.avatarUrl }),
			)
			userCell.appendChild(el('small', 'cell-sub', entry.userId))
			if (entry.accountMissing) {
				userCell.appendChild(
					el('small', 'cell-sub', 'Bu ID bir site hesabına bağlı değil; VIP oyuna yansımaz. Kullanıcı adıyla yeniden ver.'),
				)
			}
			row.appendChild(userCell)

			const state = el('td')
			if (entry.accountMissing) state.appendChild(badge('Hesap yok', 'muted'))
			if (entry.expired) state.appendChild(badge('Süresi doldu', 'muted'))
			else if (!entry.active) state.appendChild(badge('Pasif', 'muted'))
			else state.appendChild(badge(entry.lifetime ? 'Ömür boyu' : 'Aktif', 'vip'))
			row.appendChild(state)

			row.appendChild(el('td', null, entry.lifetime ? '∞' : `${entry.remainingDays} gün`))

			const granted = el('td')
			granted.appendChild(el('span', null, formatDay(entry.startedAt)))
			granted.appendChild(el('small', 'cell-sub', entry.grantedBy || '—'))
			row.appendChild(granted)

			const actions = el('td', 'col-actions')
			const group = el('div', 'row-actions')
			if (/^\d{15,25}$/.test(String(entry.userId || ''))) {
				group.appendChild(
					button('Rolü ver', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) =>
						busy(event.currentTarget, async () => {
							try {
								await post({ action: 'vip-discord-role', discordId: entry.userId, mode: 'add' })
								toast('Discord rolü verildi.')
							} catch (error) {
								toast(error.message, true)
							}
						}),
					),
				)
			}
			group.appendChild(
				button('Kaldır', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					if (!window.confirm('VIP kaldırılsın mı? Discord rolü de alınır.')) return
					busy(event.currentTarget, async () => {
						try {
							const result = await post({ action: 'vip-remove', discordId: entry.userId })
							toast(result.discord === 'ok' ? 'VIP kaldırıldı, rol alındı.' : 'VIP kaldırıldı.')
							await loadVip()
						} catch (error) {
							toast(error.message, true)
						}
					})
				}),
			)
			actions.appendChild(group)
			row.appendChild(actions)
			return row
		}),
	)

}

async function grantVip(event) {
	event.preventDefault()
	const btn = event.target.querySelector('button[type="submit"]')
	const body = {
		action: 'vip-grant',
		discordId: $('vipUser').value.trim(),
		lifetime: $('vipLifetime').checked,
		days: Number($('vipDays').value) || 30,
		tier: $('vipTier').value.trim() || 'vip',
		reason: $('vipReason').value.trim(),
	}

	await busy(btn, async () => {
		try {
			const result = await post(body)
			const who = result.username ? `@${result.username}` : 'hesaba'
			if (result.discord === 'ok') toast(`${who} hesabına VIP verildi, Discord rolü eklendi.`)
			else if (result.discord === 'site_account') toast(`${who} hesabına VIP verildi. Site hesabı olduğu için Discord rolü atlandı.`)
			else if (result.discord === 'not_configured') toast(`${who} hesabına VIP verildi. Bot tokeni tanımlı olmadığı için rol eklenmedi.`, true)
			else if (result.discord === 'role_missing') toast(`${who} hesabına VIP verildi. VIP rolü ayarlanmadığı için Discord atlandı.`)
			else toast(`${who} hesabına VIP verildi ama rol eklenemedi: ${result.discord}`, true)
			$('vipUser').value = ''
			$('vipReason').value = ''
			await loadVip()
		} catch (error) {
			toast(error.message, true)
		}
	})
}

/* ---------------- Discord üyeliği ---------------- */

async function loadMembership() {
	const data = await api('/api/admin?view=membership')
	const rows = $('membershipRows')
	if (!rows) return

	const stuck = data.rows.filter((row) => !row.member).length
	const stale = data.rows.filter((row) => row.stale).length
	if ($('membershipHint')) {
		$('membershipHint').textContent = `Önbellek ${Math.round(data.staleSeconds / 60)} dakikada bir tazelenir. ${stuck} kişi sunucuda değil (bilgi amaçlı; oyun erişimini etkilemez).`
	}
	if ($('membershipSummary')) {
		$('membershipSummary').replaceChildren(
			healthPill('Sunucuda olmayan', stuck === 0, `${stuck} / ${data.rows.length}`),
			healthPill('Bayat önbellek', stale === 0, `${stale} kayıt`),
			healthPill('Hiç kontrol edilmedi', data.unchecked.length === 0, `${data.unchecked.length} hesap`),
		)
	}

	rows.replaceChildren(
		...data.rows.map((row) => {
			const tr = el('tr')
			const cell = el('td')
			cell.appendChild(memberCell(row))
			cell.appendChild(el('small', 'cell-sub', row.id))
			tr.appendChild(cell)

			const status = el('td')
			if (row.member) status.appendChild(badge('Üye', 'ok'))
			else if (row.pending) status.appendChild(badge('Beklemede', 'muted'))
			else if (row.reason === 'not_member') status.appendChild(badge('Sunucuda değil', 'banned'))
			else status.appendChild(badge('Hata', 'banned'))
			tr.appendChild(status)

			tr.appendChild(el('td', null, row.role ? 'Var' : 'Yok'))

			const checked = el('td')
			checked.appendChild(el('span', null, relativeTime(row.checkedAt)))
			if (row.stale) checked.appendChild(el('small', 'cell-sub', 'bayat'))
			tr.appendChild(checked)

			const actions = el('td', 'col-actions')
			actions.appendChild(
				button('Yenile', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) =>
					busy(event.currentTarget, async () => {
						try {
							const result = await post({ action: 'refresh-membership', discordId: row.id })
							toast(result.status?.member ? 'Sunucuda üye.' : 'Sunucuda üye değil.')
							await loadMembership()
						} catch (error) {
							toast(error.message, true)
						}
					}),
				),
			)
			tr.appendChild(actions)
			return tr
		}),
	)

	if (!data.rows.length) rows.appendChild(emptyRow(5, 'Kayıt yok.'))

	const uncheckedRows = $('uncheckedRows')
	if (uncheckedRows) {
		uncheckedRows.replaceChildren(
			...data.unchecked.map((row) => {
				const tr = el('tr')
				const cell = el('td')
				cell.appendChild(memberCell(row))
				tr.appendChild(cell)
				tr.appendChild(el('td', null, formatDate(row.lastLoginAt)))
				const actions = el('td', 'col-actions')
				actions.appendChild(
					button('Kontrol et', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) =>
						busy(event.currentTarget, async () => {
							try {
								const result = await post({ action: 'refresh-membership', discordId: row.id })
								toast(result.status?.member ? 'Sunucuda üye.' : 'Sunucuda üye değil.')
								await loadMembership()
							} catch (error) {
								toast(error.message, true)
							}
						}),
					),
				)
				tr.appendChild(actions)
				return tr
			}),
		)
		if (!data.unchecked.length) uncheckedRows.appendChild(emptyRow(3, 'Kayıt yok.'))
	}
}

/* ---------------- sürümler ---------------- */

function splitLines(value) {
	return String(value || '')
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean)
}

async function loadReleases() {
	const data = await api('/api/admin?view=releases')
	const list = $('releaseList')
	if (!list) return

	if ($('releaseCount')) $('releaseCount').textContent = `${data.releases.length} sürüm`

	list.replaceChildren(
		...data.releases.map((release) => {
			const item = el('article', 'release-item')
			const head = el('div', 'release-head')
			const title = el('div', 'release-title')
			title.appendChild(el('strong', null, `v${release.version}`))
			title.appendChild(release.published ? badge('Yayında', 'ok') : badge('Taslak', 'muted'))
			title.appendChild(el('span', 'release-date', formatDay(release.releasedAt)))
			head.appendChild(title)

			const actions = el('div', 'row-actions')
			if (release.published) {
				actions.appendChild(
					button('Taslağa al', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) =>
						busy(event.currentTarget, async () => {
							try {
								await post({ action: 'unpublish-release', version: release.version })
								toast('Taslağa alındı.')
								await loadReleases()
							} catch (error) {
								toast(error.message, true)
							}
						}),
					),
				)
			} else {
				actions.appendChild(
					button('Yayınla', 'admin-btn admin-btn--primary admin-btn--tiny', (event) =>
						busy(event.currentTarget, async () => {
							try {
								await post({ action: 'publish-release', version: release.version })
								toast('Sürüm yayınlandı.')
								await loadReleases()
							} catch (error) {
								toast(error.message, true)
							}
						}),
					),
				)
			}
			actions.appendChild(
				button('Düzenle', 'admin-btn admin-btn--ghost admin-btn--tiny', () => startEditRelease(release)),
			)
			actions.appendChild(
				button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					if (!window.confirm(`v${release.version} silinsin mi?`)) return
					busy(event.currentTarget, async () => {
						try {
							await post({ action: 'delete-release', version: release.version })
							toast('Sürüm silindi.')
							await loadReleases()
						} catch (error) {
							toast(error.message, true)
						}
					})
				}),
			)
			head.appendChild(actions)
			item.appendChild(head)

			const meta = el('p', 'release-meta')
			const link = el('a', null, release.downloadUrl)
			link.href = release.downloadUrl
			link.target = '_blank'
			link.rel = 'noopener noreferrer'
			meta.appendChild(link)
			item.appendChild(meta)

			const facts = el('div', 'release-facts')
			facts.appendChild(el('span', null, `Boyut: ${release.sizeBytes ? formatBytes(release.sizeBytes) : '—'}`))
			facts.appendChild(
				el('span', null, `SHA-256: ${release.sha256 ? `${release.sha256.slice(0, 12)}…` : '—'}`),
			)
			item.appendChild(facts)

			if (release.notes.length) {
				const notes = el('ul', 'release-notes')
				for (const note of release.notes) notes.appendChild(el('li', null, note))
				item.appendChild(notes)
			}
			if (release.added.length) item.appendChild(el('p', 'release-group', `Eklenenler: ${release.added.join(' · ')}`))
			if (release.fixed.length) item.appendChild(el('p', 'release-group', `Düzeltmeler: ${release.fixed.join(' · ')}`))

			return item
		}),
	)

}

function startEditRelease(release) {
	releaseEditing = release.version
	$('releaseFormTitle').textContent = `v${release.version} düzenleniyor`
	$('releaseVersion').value = release.version
	$('releaseVersion').readOnly = true
	$('releaseUrl').value = release.downloadUrl
	$('releaseSha').value = release.sha256 || ''
	$('releaseSignature').value = release.signature || ''
	$('releaseSize').value = release.sizeBytes || ''
	$('releaseNotes').value = release.notes.join('\n')
	$('releaseAdded').value = release.added.join('\n')
	$('releaseFixed').value = release.fixed.join('\n')
	$('releasePublished').checked = release.published
	$('releaseSubmit').textContent = 'Değişiklikleri kaydet'
	$('releaseReset').hidden = false
	$('releaseForm').scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function resetReleaseForm() {
	releaseEditing = null
	$('releaseFormTitle').textContent = 'Yeni sürüm'
	$('releaseForm').reset()
	$('releaseVersion').readOnly = false
	$('releasePublished').checked = true
	$('releaseSubmit').textContent = 'Sürümü kaydet'
	$('releaseReset').hidden = true
}

async function saveRelease(event) {
	event.preventDefault()
	const btn = $('releaseSubmit')
	const body = {
		action: 'save-release',
		edit: Boolean(releaseEditing),
		version: $('releaseVersion').value.trim(),
		downloadUrl: $('releaseUrl').value.trim(),
		sha256: $('releaseSha').value.trim(),
		signature: $('releaseSignature').value.trim(),
		sizeBytes: $('releaseSize').value,
		notes: splitLines($('releaseNotes').value),
		added: splitLines($('releaseAdded').value),
		fixed: splitLines($('releaseFixed').value),
		published: $('releasePublished').checked,
	}

	await busy(btn, async () => {
		try {
			const result = await post(body)
			toast(result.published ? `v${result.version} yayında.` : `v${result.version} taslak olarak kaydedildi.`)
			resetReleaseForm()
			await loadReleases()
		} catch (error) {
			toast(error.message, true)
		}
	})
}

/* ---------------- duyuru kuyruğu ---------------- */

function statusBadge(item) {
	if (item.status === 'sent') return badge('Gönderildi', 'ok')
	if (item.status === 'cancelled') return badge('İptal', 'muted')
	if (item.status === 'approved') return badge('Onaylandı', 'vip')
	return badge('Onay bekliyor', 'pending')
}

async function loadQueue() {
	let data
	try {
		data = await api('/api/admin?view=queue')
	} catch (error) {
		toast(error.message, true)
		return
	}
	const settings = await api('/api/admin?view=settings').catch(() => null)
	// Discord ayarları yalnızca 'settings' izni olan rollere açıktır.
	if ($('queueSettingsToggle')) $('queueSettingsToggle').hidden = !settings
	if ($('queueSettingsForm') && !settings) $('queueSettingsForm').hidden = true

	if ($('queueChannel')) $('queueChannel').textContent = data.channelId ? `#${data.channelId}` : 'ayarlanmadı'

	const pending = data.items.filter((item) => item.status === 'pending').length
	if ($('queueCount')) $('queueCount').textContent = `${pending} onay bekliyor · ${data.items.length} kayıt`

	const list = $('queueList')
	if (!list) return

	list.replaceChildren(
		...data.items.map((item) => {
			const card = el('article', `queue-item${item.status === 'sent' ? ' is-sent' : ''}`)
			const head = el('div', 'queue-head')
			const title = el('div', 'queue-title')
			title.appendChild(el('strong', null, item.title))
			title.appendChild(statusBadge(item))
			head.appendChild(title)
			head.appendChild(el('span', 'queue-date', formatDate(item.publishedAt)))
			card.appendChild(head)

			card.appendChild(el('p', 'queue-body', item.body))

			const facts = el('div', 'release-facts')
			facts.appendChild(el('span', null, `Tür: ${item.kind}`))
			if (item.version) facts.appendChild(el('span', null, `Sürüm: ${item.version}`))
			if (item.createdBy) facts.appendChild(el('span', null, `Oluşturan: ${item.createdBy}`))
			if (item.sentAt) facts.appendChild(el('span', null, `Gönderildi: ${formatDate(item.sentAt)}`))
			card.appendChild(facts)
			if (item.error) card.appendChild(el('p', 'queue-error', `Hata: ${item.error}`))

			const actions = el('div', 'row-actions queue-actions')

			if (item.status === 'pending') {
				actions.appendChild(
					button('Onayla', 'admin-btn admin-btn--tiny', (event) =>
						busy(event.currentTarget, async () => {
							try {
								await post({ action: 'queue-approve', id: item.id })
								toast('Duyuru onaylandı.')
								await loadQueue()
							} catch (error) {
								toast(error.message, true)
							}
						}),
					),
				)
			}

			if (item.status === 'approved') {
				actions.appendChild(
					button('Discord’a gönder', 'admin-btn admin-btn--primary admin-btn--tiny', (event) => {
						if (!window.confirm('Duyuru Discord kanalına gönderilsin mi?')) return
						busy(event.currentTarget, async () => {
							try {
								await post({ action: 'queue-send', id: item.id })
								toast('Duyuru Discord’a gönderildi.')
								await loadQueue()
							} catch (error) {
								toast(error.message, true)
							}
						})
					}),
				)
			}

			if (item.status === 'pending' || item.status === 'approved') {
				actions.appendChild(
					button('İptal', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) =>
						busy(event.currentTarget, async () => {
							try {
								await post({ action: 'queue-cancel', id: item.id })
								toast('Duyuru iptal edildi.')
								await loadQueue()
							} catch (error) {
								toast(error.message, true)
							}
						}),
					),
				)
			}

			if (item.status !== 'sent') {
				actions.appendChild(
					button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
						if (!window.confirm('Taslak silinsin mi?')) return
						busy(event.currentTarget, async () => {
							try {
								await post({ action: 'queue-delete', id: item.id })
								toast('Taslak silindi.')
								await loadQueue()
							} catch (error) {
								toast(error.message, true)
							}
						})
					}),
				)
			}

			if (item.status === 'sent' && item.url) {
				const link = el('a', 'admin-link', 'Bağlantıyı aç →')
				link.href = item.url
				link.target = '_blank'
				link.rel = 'noopener noreferrer'
				actions.appendChild(link)
			}

			card.appendChild(actions)
			return card
		}),
	)


	if (!data.items.length) list.appendChild(el('p', 'admin-empty', 'Kuyruk boş. Henüz taslak yok.'))

	if ($('queueBadge')) {
		$('queueBadge').textContent = String(pending)
		$('queueBadge').hidden = pending === 0
	}

	if ($('announceChannelId') && !$('announceChannelId').value) {
		$('announceChannelId').value = data.channelId || ''
	}
	if ($('vipRoleId') && !$('vipRoleId').value) {
		$('vipRoleId').value = settings?.settings?.vipRoleId || ''
	}
}

async function createQueueItem(event) {
	event.preventDefault()
	const btn = event.target.querySelector('button[type="submit"]')
	const body = {
		action: 'queue-create',
		title: $('queueTitle').value.trim(),
		body: $('queueBody').value.trim(),
		kind: $('queueKind').value,
		url: $('queueUrl').value.trim(),
		version: $('queueVersion').value.trim(),
	}
	await busy(btn, async () => {
		try {
			await post(body)
			toast('Taslak oluşturuldu. Onaylayınca Discord’a gönderilebilir.')
			$('queueForm').reset()
			await loadQueue()
		} catch (error) {
			toast(error.message, true)
		}
	})
}

async function saveQueueSettings(event) {
	event.preventDefault()
	const btn = event.target.querySelector('button[type="submit"]')
	const body = {
		action: 'save-settings',
		announceChannelId: $('announceChannelId').value.trim(),
		vipRoleId: $('vipRoleId').value.trim(),
	}
	await busy(btn, async () => {
		try {
			await post(body)
			toast('Discord ayarları kaydedildi.')
			await loadQueue()
		} catch (error) {
			toast(error.message, true)
		}
	})
}

/* ---------------- site duyuruları ---------------- */

async function loadAnnouncements() {
	const data = await api('/api/admin?view=announcements')
	if ($('announceCount')) $('announceCount').textContent = `${data.announcements.length} duyuru`

	$('announceRows').replaceChildren(
		...data.announcements.map((item) => {
			const row = el('tr')
			row.appendChild(el('td', null, item.title))
			row.appendChild(el('td', null, formatDate(item.created_at)))

			const actions = el('td', 'col-actions')
			actions.appendChild(
				button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) =>
					busy(event.currentTarget, async () => {
						try {
							await post({ action: 'delete-announcement', id: item.id })
							toast('Duyuru silindi.')
							await loadAnnouncements()
						} catch (error) {
							toast(error.message, true)
						}
					}),
				),
			)
			row.appendChild(actions)
			return row
		}),
	)
	if (!data.announcements.length) $('announceRows').appendChild(emptyRow(3))
}

async function createAnnouncement(event) {
	event.preventDefault()
	const btn = event.target.querySelector('button[type="submit"]')
	const title = $('announceTitle')
	const body = $('announceBody')
	await busy(btn, async () => {
		try {
			await post({ action: 'announce', title: title.value, body: body.value })
			title.value = ''
			body.value = ''
			toast('Duyuru yayınlandı.')
			await loadAnnouncements()
		} catch (error) {
			toast(error.message, true)
		}
	})
}

/* ---------------- launcher haberleri ---------------- */

function resetNewsForm() {
	$('newsId').value = ''
	$('newsTitle').value = ''
	$('newsBadge').value = ''
	$('newsBody').value = ''
	$('newsPublished').checked = true
	$('newsFormTitle').textContent = 'Yeni haber'
	$('newsCancel').hidden = true
}

function editNews(item) {
	$('newsId').value = String(item.id)
	$('newsTitle').value = item.title
	$('newsBadge').value = item.badge || ''
	$('newsBody').value = item.body
	$('newsPublished').checked = item.published
	$('newsFormTitle').textContent = 'Haberi düzenle'
	$('newsCancel').hidden = false
	$('newsTitle').focus()
}

async function loadNews() {
	const data = await api('/api/admin?view=news')
	if ($('newsCount')) $('newsCount').textContent = `${data.news.length} haber`

	const rows = $('newsRows')
	if (!rows) return
	rows.replaceChildren(
		...data.news.map((item) => {
			const row = el('tr')
			row.appendChild(el('td', null, item.title))
			row.appendChild(el('td', null, item.badge || '—'))

			const status = el('td')
			status.appendChild(item.published ? badge('Yayında', 'ok') : badge('Taslak', 'muted'))
			row.appendChild(status)
			row.appendChild(el('td', null, formatDate(item.createdAt)))

			const actions = el('td', 'col-actions')
			actions.appendChild(
				button('Düzenle', 'admin-btn admin-btn--ghost admin-btn--tiny', () => editNews(item)),
			)
			actions.appendChild(
				button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					if (!window.confirm(`"${item.title}" silinsin mi?`)) return
					busy(event.currentTarget, async () => {
						try {
							await post({ action: 'delete-news', id: item.id })
							toast('Haber silindi.')
							if ($('newsId').value === String(item.id)) resetNewsForm()
							await loadNews()
						} catch (error) {
							toast(error.message, true)
						}
					})
				}),
			)
			row.appendChild(actions)
			return row
		}),
	)
	if (!data.news.length) rows.appendChild(emptyRow(5, 'Henüz haber yok.'))
}

async function saveNews(event) {
	event.preventDefault()
	const id = $('newsId').value
	const btn = event.target.querySelector('button[type="submit"]')
	await busy(btn, async () => {
		try {
			await post({
				action: 'save-news',
				id: id || undefined,
				title: $('newsTitle').value,
				body: $('newsBody').value,
				badge: $('newsBadge').value,
				published: $('newsPublished').checked,
			})
			toast(id ? 'Haber güncellendi.' : 'Haber eklendi.')
			resetNewsForm()
			await loadNews()
		} catch (error) {
			toast(error.message, true)
		}
	})
}

/* ---------------- launcher sunucuları ---------------- */

function resetServerForm() {
	$('serverId').value = ''
	$('serverName').value = ''
	$('serverAddress').value = ''
	$('serverTag').value = ''
	$('serverSort').value = '0'
	$('serverIcon').value = ''
	$('serverDescription').value = ''
	$('serverPublished').checked = true
	$('serverIngame').checked = false
	delete $('serverIngame').dataset.confirmed
	$('serverPublished').disabled = false
	$('serverDuration').value = 'permanent'
	$('serverCustomDays').value = '10'
	$('serverCustomDaysField').hidden = true
	$('serverDurationHint').textContent = 'Süre bitince sunucu launcher listesinden kalkar.'
	const keep = $('serverDuration').querySelector('option[value="keep"]')
	if (keep) keep.hidden = true
	$('serverFormTitle').textContent = 'Yeni sunucu'
	$('serverCancel').hidden = true
}

function updateServerDurationFields() {
	$('serverCustomDaysField').hidden = $('serverDuration').value !== 'custom'
}

function editServer(item) {
	$('serverId').value = String(item.id)
	$('serverName').value = item.name
	$('serverAddress').value = item.address
	$('serverTag').value = item.tag || ''
	$('serverSort').value = String(item.sortOrder ?? 0)
	$('serverIcon').value = item.iconUrl || ''
	$('serverDescription').value = item.description || ''
	$('serverPublished').checked = item.published
	$('serverIngame').checked = Boolean(item.ingame)
	if (item.ingame) $('serverIngame').dataset.confirmed = '1'
	else delete $('serverIngame').dataset.confirmed
	$('serverPublished').disabled = Boolean(item.ingame)

	const keep = $('serverDuration').querySelector('option[value="keep"]')
	const hint = $('serverDurationHint')

	if (item.expiresAt) {
		const now = Math.floor(Date.now() / 1000)
		const daysLeft = Math.max(0, Math.ceil((item.expiresAt - now) / 86400))
		if (keep) {
			keep.hidden = false
			keep.textContent = `Mevcut süreyi koru (${daysLeft} gün kaldı)`
		}
		$('serverDuration').value = 'keep'
		hint.textContent = `Bitiş: ${formatDate(item.expiresAt)}. Süre dolunca listeden kalkar.`
	} else {
		if (keep) keep.hidden = true
		$('serverDuration').value = 'permanent'
		hint.textContent = 'Kalıcı yayında. Bir süre seçersen otomatik kalkar.'
	}

	updateServerDurationFields()
	$('serverFormTitle').textContent = 'Sunucuyu düzenle'
	$('serverCancel').hidden = false
	$('serverName').focus()
}

async function loadServers() {
	const data = await api('/api/admin?view=servers')
	if ($('serverCount')) $('serverCount').textContent = `${data.servers.length} sunucu`
	const now = Math.floor(Date.now() / 1000)

	const rows = $('serverRows')
	if (!rows) return
	rows.replaceChildren(
		...data.servers.map((item) => {
			const row = el('tr')
			const nameCell = el('td')
			const title = el('strong', null, item.name)
			nameCell.appendChild(title)
			if (item.ingame) nameCell.appendChild(badge(' Sponsor', 'ok'))
			if (item.tag) nameCell.appendChild(el('small', null, ` ${item.tag}`))
			row.appendChild(nameCell)
			row.appendChild(el('td', null, item.address))
			row.appendChild(el('td', null, String(item.sortOrder ?? 0)))

			const ends = el('td')
			if (!item.expiresAt) {
				ends.appendChild(el('span', null, 'Kalıcı'))
			} else if (item.expiresAt <= now) {
				ends.appendChild(el('span', null, formatDay(item.expiresAt)))
			} else {
				const daysLeft = Math.max(1, Math.ceil((item.expiresAt - now) / 86400))
				ends.appendChild(el('div', null, formatDay(item.expiresAt)))
				ends.appendChild(el('small', null, `${daysLeft} gün kaldı`))
			}
			row.appendChild(ends)

			const status = el('td')
			if (item.expiresAt && item.expiresAt <= now) {
				status.appendChild(badge('Süresi doldu', 'banned'))
			} else {
				status.appendChild(item.published ? badge('Yayında', 'ok') : badge('Taslak', 'muted'))
			}
			row.appendChild(status)

			const actions = el('td', 'col-actions')
			actions.appendChild(
				button('Düzenle', 'admin-btn admin-btn--ghost admin-btn--tiny', () => editServer(item)),
			)
			actions.appendChild(
				button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					if (!window.confirm(`"${item.name}" silinsin mi?`)) return
					busy(event.currentTarget, async () => {
						try {
							await post({ action: 'delete-server', id: item.id })
							toast('Sunucu silindi.')
							if ($('serverId').value === String(item.id)) resetServerForm()
							await loadServers()
						} catch (error) {
							toast(error.message, true)
						}
					})
				}),
			)
			row.appendChild(actions)
			return row
		}),
	)
	if (!data.servers.length) rows.appendChild(emptyRow(5, 'Henüz sunucu yok.'))
}

async function loadIngameServers() {
	const data = await api('/api/admin?view=ingame')
	const rows = $('ingameRows')
	if (!rows) return

	rows.replaceChildren(
		...data.servers.map((item) => {
			const row = el('tr')

			const stats = item.stats || {}
			const nameCell = el('td')
			nameCell.appendChild(el('strong', null, `★ ${item.name}`))
			const statMeta = el('small', null, `Sıra ${item.sortOrder ?? 0}`)
			nameCell.appendChild(statMeta)
			row.appendChild(nameCell)

			row.appendChild(el('td', null, item.address))
			const num = (value) => Number(value || 0).toLocaleString('tr-TR')
			row.appendChild(el('td', null, num(stats.copiesSite)))
			row.appendChild(el('td', null, num(stats.copiesLauncher)))
			row.appendChild(el('td', null, num(stats.joinLauncher ?? stats.joinClicks)))
			row.appendChild(el('td', null, num(stats.uniqueCopiers)))
			row.appendChild(el('td', null, num(stats.uniqueJoiners)))

			const status = el('td')
			status.appendChild(item.published ? badge('Yayında', 'ok') : badge('Taslak', 'muted'))
			status.appendChild(el('small', null, ' Kalıcı'))
			row.appendChild(status)

			const actions = el('td', 'col-actions')
			actions.appendChild(
				button('Düzenle', 'admin-btn admin-btn--ghost admin-btn--tiny', () => {
					switchView('servers')
					editServer(item)
				}),
			)
			row.appendChild(actions)
			return row
		}),
	)

	if (!data.servers.length) {
		rows.appendChild(
			emptyRow(9, 'Sponsor sunucu yok. "Yeni sponsor sunucu" ile ekleyebilirsin.'),
		)
	}
}

async function saveServer(event) {
	event.preventDefault()
	const id = $('serverId').value
	const mode = $('serverDuration').value
	const sponsorBox = $('serverIngame')
	const sponsor = Boolean(sponsorBox?.checked)
	const serverName = $('serverName').value.trim()
	if (sponsor && sponsorBox.dataset.confirmed !== '1') {
		const ok = window.confirm(
			`"${serverName || 'Bu sunucu'}" sponsor sunucu olarak kaydedilsin mi?\n\nSponsor sunucular launcher'da öne çıkar ve oyun içi multiplayer listesine kalıcı (silinemez) eklenir.`,
		)
		if (!ok) return
		sponsorBox.dataset.confirmed = '1'
	}
	const payload = {
		action: 'save-server',
		id: id || undefined,
		name: $('serverName').value,
		address: $('serverAddress').value,
		tag: $('serverTag').value,
		sortOrder: Number($('serverSort').value) || 0,
		iconUrl: $('serverIcon').value,
		description: $('serverDescription').value,
		published: sponsor ? true : $('serverPublished').checked,
		ingame: sponsor,
	}

	// "keep" seçiliyse süre alanı hiç gönderilmez; API mevcut bitişi korur.
	if (mode === 'permanent') {
		payload.duration = 'permanent'
	} else if (mode === 'custom') {
		const days = Number($('serverCustomDays').value)
		if (!Number.isFinite(days) || !Number.isInteger(days) || days < 1 || days > 3650) {
			toast('Gün sayısı 1-3650 arasında olmalı.', true)
			return
		}
		payload.duration = 'custom'
		payload.customDays = days
	} else if (mode !== 'keep') {
		payload.duration = mode
	}

	const btn = event.target.querySelector('button[type="submit"]')
	await busy(btn, async () => {
		try {
			await post(payload)
			toast(
				sponsor
					? id
						? 'Sponsor sunucu güncellendi ve yayına alındı.'
						: 'Sponsor sunucu eklendi ve yayına alındı.'
					: id
						? 'Sunucu güncellendi.'
						: 'Sunucu eklendi.',
			)
			resetServerForm()
			await Promise.all([loadServers(), loadIngameServers().catch(() => {})])
		} catch (error) {
			toast(error.message, true)
		}
	})
}

/* ---------------- discord üyeleri ---------------- */

function memberAvatar(member) {
	if (!member.avatar) return null
	const animated = member.avatar.startsWith('a_')
	return `https://cdn.discordapp.com/avatars/${member.id}/${member.avatar}.${animated ? 'gif' : 'png'}?size=64`
}

async function loadDiscord() {
	const data = await api('/api/admin?view=discord')
	const hint = $('discordHint')
	if (hint) {
		if (!data.configured) {
			hint.textContent =
				'Discord bot bağlı değil. DISCORD_BOT_TOKEN ve DISCORD_GUILD_ID tanımlandığında üye listesi burada görünür.'
		} else if (data.error) {
			hint.textContent = `Discord hatası: ${data.error}`
		} else {
			hint.textContent = `${data.guild.name} · ${data.guild.memberCount} üye`
		}
	}

	const rows = $('memberRows')
	rows.replaceChildren(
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
	if (!(data.members || []).length) rows.appendChild(emptyRow(3))
}

/* ---------------- pelerinler ---------------- */

const capeState = {
	texture: null,
	width: 0,
	height: 0,
	crop: null,
	editingId: null,
}

// Sahnede kırpma çerçevesinin kapladığı alan (CSS'teki .cape-stage-frame ile aynı).
const STAGE_BOX = { width: 170, height: 272 }

function renderCapePreview(container, cape) {
	if (!container || !cape) return
	container.replaceChildren()
	const image = el('img')
	image.alt = ''
	image.src = cape.url
	container.appendChild(image)
	window.BlockiumCapes.applyToImage(image, cape)
}

function capeInput() {
	return { width: capeState.width, height: capeState.height, crop: capeState.crop }
}

function updateLivePreview() {
	if (!capeState.texture) return
	const image = $('capeLiveImage')
	image.src = capeState.texture
	window.BlockiumCapes.applyToImage(image, capeInput())
}

function updateStage() {
	if (!capeState.texture) return
	const capes = window.BlockiumCapes
	const input = capeInput()

	const stageImage = $('capeStageImage')
	stageImage.src = capeState.texture
	capes.applyToImage(stageImage, input)
	updateLivePreview()

	const crop = capeState.crop

	if ($('capeCropReadout')) {
		$('capeCropReadout').textContent =
			`${capeState.width}×${capeState.height} doku · ${Math.round(crop.w)}×${Math.round(crop.h)} px bölge · ${crop.x.toFixed(1)}, ${crop.y.toFixed(1)}`
	}
	if ($('capeEditorMeta')) {
		$('capeEditorMeta').textContent =
			`${capeState.width}×${capeState.height} görsel · sürükle, tekerlekle yakınlaştır`
	}

	const zoom = $('capeZoom')
	if (zoom) {
		const max = capes.maxZoom(input)
		zoom.max = String(Math.max(1.01, Math.min(max, 64)))
		zoom.value = String(Math.min(Number(zoom.max), capes.zoomLevel(input)))
		if ($('capeZoomValue')) {
			$('capeZoomValue').textContent = `${Number(zoom.value).toFixed(1)}×`
		}
	}
}

function openCapeEditor({ name, texture, width, height, crop, id }) {
	capeState.texture = texture
	capeState.width = width
	capeState.height = height
	capeState.crop = crop
	capeState.editingId = id ?? null

	if (name !== undefined && $('capeName')) $('capeName').value = name

	$('capeEditor').hidden = false
	$('capeSaveButton').textContent = id ? 'Değişiklikleri kaydet' : 'Pelerini ekle'
	updateStage()
	$('capeEditor').scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

function closeCapeEditor() {
	$('capeEditor').hidden = true
	capeState.texture = null
	capeState.width = 0
	capeState.height = 0
	capeState.crop = null
	capeState.editingId = null
	if ($('capeZoom')) $('capeZoom').value = '1'
}

async function pickCapeFile(file) {
	if (!file) return
	if (!String(file.type).includes('png')) return toast('Dosya PNG olmalı.', true)
	if (file.size > 256 * 1024) return toast('PNG 256 KB üstüne çıkamaz.', true)

	const dataUrl = await readAsDataUrl(file)
	const image = await loadImage(dataUrl)
	const width = image.naturalWidth || image.width
	const height = image.naturalHeight || image.height
	if (!width || !height) return toast('Görsel boyutu okunamadı.', true)

	const capes = window.BlockiumCapes
	openCapeEditor({
		name: $('capeName').value,
		texture: dataUrl,
		width,
		height,
		crop: capes.defaultCrop(width, height),
		id: null,
	})
}

function loadImage(src) {
	return new Promise((resolve, reject) => {
		const image = new Image()
		image.onload = () => resolve(image)
		image.onerror = () => reject(new Error('Görsel açılamadı.'))
		image.src = src
	})
}

function readAsDataUrl(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result))
		reader.onerror = () => reject(new Error('Dosya okunamadı.'))
		reader.readAsDataURL(file)
	})
}

async function saveCape() {
	if (!capeState.texture || !capeState.crop) return toast('Önce bir görsel seç.', true)
	const btn = $('capeSaveButton')
	const name = $('capeName').value.trim()
	if (!name) return toast('Pelerin adı gerekli.', true)

	await busy(btn, async () => {
		try {
			if (capeState.editingId) {
				await post({
					action: 'update-cape',
					id: capeState.editingId,
					name,
					...capeState.crop,
				})
				toast('Pelerin güncellendi.')
			} else {
				await post({
					action: 'add-cape',
					name,
					texture: capeState.texture,
					...capeState.crop,
				})
				toast('Pelerin eklendi.')
			}
			$('capeName').value = ''
			$('capeFile').value = ''
			closeCapeEditor()
			await loadCapes()
		} catch (error) {
			toast(error.message, true)
		}
	})
}

function bindCapeEditor() {
	const stage = $('capeStage')
	if (!stage) return
	const capes = window.BlockiumCapes

	let dragging = null

	stage.addEventListener('pointerdown', (event) => {
		if (!capeState.texture) return
		event.preventDefault()
		dragging = { x: event.clientX, y: event.clientY }
		stage.setPointerCapture(event.pointerId)
		stage.classList.add('is-dragging')
	})

	stage.addEventListener('pointermove', (event) => {
		if (!dragging) return
		const delta = { x: event.clientX - dragging.x, y: event.clientY - dragging.y }
		if (!delta.x && !delta.y) return
		dragging = { x: event.clientX, y: event.clientY }
		capeState.crop = capes.panCrop(capeInput(), delta, STAGE_BOX)
		updateStage()
	})

	function endDrag(event) {
		if (!dragging) return
		dragging = null
		stage.classList.remove('is-dragging')
		if (event && stage.hasPointerCapture && stage.hasPointerCapture(event.pointerId)) {
			stage.releasePointerCapture(event.pointerId)
		}
	}

	stage.addEventListener('pointerup', endDrag)
	stage.addEventListener('pointercancel', endDrag)

	stage.addEventListener(
		'wheel',
		(event) => {
			if (!capeState.texture) return
			event.preventDefault()
			const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12
			capeState.crop = capes.zoomCrop(capeInput(), factor)
			updateStage()
		},
		{ passive: false },
	)

	stage.addEventListener('keydown', (event) => {
		if (!capeState.texture) return
		const steps = {
			ArrowLeft: [-1, 0],
			ArrowRight: [1, 0],
			ArrowUp: [0, -1],
			ArrowDown: [0, 1],
		}
		const step = steps[event.key]
		if (!step) return
		event.preventDefault()
		capeState.crop = capes.nudgeCrop(
			capeInput(),
			event.shiftKey ? step[0] * 4 : step[0],
			event.shiftKey ? step[1] * 4 : step[1],
		)
		updateStage()
	})

	$('capeFitButton')?.addEventListener('click', () => {
		if (!capeState.texture) return
		capeState.crop = capes.fullCrop(capeState.width, capeState.height)
		updateStage()
	})

	$('capeFillButton')?.addEventListener('click', () => {
		if (!capeState.texture) return
		capeState.crop = capes.frameCrop(capeState.width, capeState.height)
		updateStage()
	})

	$('capeZoom')?.addEventListener('input', () => {
		if (!capeState.texture) return
		capeState.crop = capes.setZoom(capeInput(), Number($('capeZoom').value))
		updateStage()
	})

	document.querySelectorAll('[data-nudge]').forEach((node) => {
		node.addEventListener('click', () => {
			if (!capeState.texture) return
			const steps = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }
			const step = steps[node.dataset.nudge] || [0, 0]
			capeState.crop = capes.nudgeCrop(capeInput(), step[0], step[1])
			updateStage()
		})
	})

	$('capeSaveButton')?.addEventListener('click', saveCape)
	$('capeCancelButton')?.addEventListener('click', () => {
		closeCapeEditor()
		$('capeFile').value = ''
	})
}

async function loadCapes() {
	const data = await api('/api/admin?view=capes')
	const grid = $('capeAdminGrid')
	if (!grid) return
	if ($('capeCount')) $('capeCount').textContent = `${data.capes.length} pelerin`

	grid.replaceChildren(
		...data.capes.map((cape) => {
			const item = el('li', 'cape-admin-card')
			const preview = el('div', 'cape-admin-preview')
			const crop = el('span', 'cape-crop')
			renderCapePreview(crop, {
				url: `/api/capes/${cape.id}.png`,
				width: cape.tex_width,
				height: cape.tex_height,
				crop: { x: cape.crop_x, y: cape.crop_y, w: cape.crop_w, h: cape.crop_h },
			})
			preview.appendChild(crop)

			const info = el('div', 'cape-admin-info')
			const text = el('span')
			text.appendChild(el('strong', null, cape.name))
			text.appendChild(el('small', null, ` · ${cape.equipped_count} kuşanma`))
			info.appendChild(text)

			const actions = el('div', 'row-actions')
			actions.appendChild(
				button('Düzenle', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					busy(event.currentTarget, async () => {
						try {
							const texture = `/api/capes/${cape.id}.png`
							const image = await loadImage(texture)
							openCapeEditor({
								name: cape.name,
								texture,
								width: cape.tex_width || image.naturalWidth,
								height: cape.tex_height || image.naturalHeight,
								crop: { x: cape.crop_x, y: cape.crop_y, w: cape.crop_w, h: cape.crop_h },
								id: cape.id,
							})
						} catch (error) {
							toast(error.message, true)
						}
					})
				}),
			)
			actions.appendChild(
				button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					if (!window.confirm(`“${cape.name}” pelerini silinsin mi?`)) return
					busy(event.currentTarget, async () => {
						try {
							await post({ action: 'delete-cape', id: cape.id })
							toast('Pelerin silindi.')
							await loadCapes()
						} catch (error) {
							toast(error.message, true)
						}
					})
				}),
			)
			info.appendChild(actions)

			item.appendChild(preview)
			item.appendChild(info)
			return item
		}),
	)

	if ($('capeAdminEmpty')) $('capeAdminEmpty').hidden = data.capes.length > 0
}

/* ---------------- mağaza ---------------- */

const SHOP_ASPECT = 16 / 10
const SHOP_STAGE_BOX = { width: 260, height: 162.5 }

const shopState = {
	categories: [],
	products: [],
	editingId: null,
	texture: null,
	imageEl: null,
	imgWidth: 0,
	imgHeight: 0,
	crop: null,
	changed: false,
}

function formatTry(value) {
	const number = Number(value) || 0
	if (number <= 0) return 'Ücretsiz'
	const hasFraction = Math.round(number * 100) % 100 !== 0
	return `₺${number.toLocaleString('tr-TR', {
		minimumFractionDigits: hasFraction ? 2 : 0,
		maximumFractionDigits: 2,
	})}`
}

function effectivePrices(price, salePrice) {
	const normal = Number(price) || 0
	const hasSale = salePrice !== null && salePrice !== '' && Number.isFinite(Number(salePrice))
	const sale = hasSale ? Number(salePrice) : null
	if (sale !== null && sale < normal) return { old: normal, current: sale, discounted: true }
	return { old: null, current: normal, discounted: false }
}

function shopCategoryName(id) {
	const found = shopState.categories.find((category) => category.id === Number(id))
	return found ? found.name : 'Kategorisiz'
}

function renderShopCategoryOptions(selectedId) {
	const select = $('shopProductCategory')
	if (!select) return
	const current = selectedId ?? (Number(select.value) || shopState.categories[0]?.id || null)
	select.replaceChildren(
		...shopState.categories.map((category) => {
			const option = el('option', null, category.name)
			option.value = String(category.id)
			return option
		}),
	)
	if (current && shopState.categories.some((category) => category.id === Number(current))) {
		select.value = String(current)
	}
}

function renderShopCategories() {
	const list = $('shopCategoryList')
	if (!list) return
	list.replaceChildren(
		...shopState.categories.map((category) => {
			const item = el('li', 'shop-admin-cat')
			const text = el('span', 'shop-admin-cat-text')
			text.appendChild(el('strong', null, category.name))
			text.appendChild(el('small', null, `${category.productCount} ürün · sıra ${category.sortOrder}`))
			item.appendChild(text)

			const actions = el('div', 'row-actions')
			actions.appendChild(
				button('Düzenle', 'admin-btn admin-btn--ghost admin-btn--tiny', () => {
					$('shopCategoryId').value = String(category.id)
					$('shopCategoryName').value = category.name
					$('shopCategorySort').value = String(category.sortOrder ?? 0)
					$('shopCategorySubmit').textContent = 'Kategoriyi kaydet'
					$('shopCategoryCancel').hidden = false
					$('shopCategoryName').focus()
				}),
			)
			actions.appendChild(
				button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					const extra = category.productCount ? ` İçindeki ${category.productCount} ürün de silinecek.` : ''
					if (!window.confirm(`“${category.name}” kategorisi silinsin mi?${extra}`)) return
					busy(event.currentTarget, async () => {
						try {
							await post({ action: 'shop-category-delete', id: category.id })
							toast('Kategori silindi.')
							if (shopState.editingId) {
								const product = shopState.products.find((row) => row.id === shopState.editingId)
								if (product && product.categoryId === category.id) resetShopForm()
							}
							await loadShop()
						} catch (error) {
							toast(error.message, true)
						}
					})
				}),
			)
			item.appendChild(actions)
			return item
		}),
	)
	if ($('shopCategoryEmpty')) $('shopCategoryEmpty').hidden = shopState.categories.length > 0
}

function resetShopCategoryForm() {
	if ($('shopCategoryId')) $('shopCategoryId').value = ''
	if ($('shopCategoryName')) $('shopCategoryName').value = ''
	if ($('shopCategorySort')) $('shopCategorySort').value = '0'
	if ($('shopCategorySubmit')) $('shopCategorySubmit').textContent = 'Kategori ekle'
	if ($('shopCategoryCancel')) $('shopCategoryCancel').hidden = true
}

async function saveShopCategory(event) {
	event.preventDefault()
	const btn = $('shopCategorySubmit')
	const id = $('shopCategoryId').value ? Number($('shopCategoryId').value) : null
	const body = {
		action: 'shop-category-save',
		id: id || undefined,
		name: $('shopCategoryName').value.trim(),
		sortOrder: Number($('shopCategorySort').value) || 0,
	}
	await busy(btn, async () => {
		try {
			await post(body)
			toast(id ? 'Kategori güncellendi.' : 'Kategori eklendi.')
			resetShopCategoryForm()
			await loadShop()
		} catch (error) {
			toast(error.message, true)
		}
	})
}

function defaultShopCrop(width, height) {
	let cropWidth = width
	let cropHeight = width / SHOP_ASPECT
	if (cropHeight > height) {
		cropHeight = height
		cropWidth = height * SHOP_ASPECT
	}
	return clampShopCrop(
		{ x: (width - cropWidth) / 2, y: (height - cropHeight) / 2, w: cropWidth, h: cropHeight },
		width,
		height,
	)
}

function clampShopCrop(crop, width, height) {
	const maxW = Math.max(1, Math.min(width, height * SHOP_ASPECT))
	const w = Math.min(Math.max(1, crop.w), maxW)
	const h = w / SHOP_ASPECT
	return {
		x: Math.min(Math.max(0, crop.x), width - w),
		y: Math.min(Math.max(0, crop.y), height - h),
		w,
		h,
	}
}

function shopZoomLevel() {
	if (!shopState.crop || !shopState.imgWidth) return 1
	const base = defaultShopCrop(shopState.imgWidth, shopState.imgHeight)
	return Math.max(1, base.w / shopState.crop.w)
}

function setShopZoom(level) {
	if (!shopState.crop || !shopState.imageEl) return
	const base = defaultShopCrop(shopState.imgWidth, shopState.imgHeight)
	const w = Math.max(12, base.w / Math.max(1, level))
	const h = w / SHOP_ASPECT
	const cx = shopState.crop.x + shopState.crop.w / 2
	const cy = shopState.crop.y + shopState.crop.h / 2
	shopState.crop = clampShopCrop({ x: cx - w / 2, y: cy - h / 2, w, h }, shopState.imgWidth, shopState.imgHeight)
	shopState.changed = true
	updateShopEditor()
}

function updateShopLiveFields() {
	const category = $('shopProductCategory')
	if ($('shopLiveCategory')) $('shopLiveCategory').textContent = category?.selectedOptions?.[0]?.textContent || 'Kategori'
	if ($('shopLiveName')) $('shopLiveName').textContent = $('shopProductName')?.value.trim() || 'Ürün adı'
	if ($('shopLiveDesc')) $('shopLiveDesc').textContent = $('shopProductDescription')?.value.trim() || 'Ürün açıklaması burada görünecek.'
	const badge = $('shopProductBadge')?.value.trim() || ''
	if ($('shopLiveBadge')) {
		$('shopLiveBadge').textContent = badge
		$('shopLiveBadge').hidden = !badge
	}
	const priceRaw = $('shopProductPrice')?.value
	const saleRaw = $('shopProductSale')?.value
	const prices = effectivePrices(priceRaw === '' ? 0 : priceRaw, saleRaw === '' || saleRaw === undefined ? null : saleRaw)
	if ($('shopLivePrice')) $('shopLivePrice').textContent = formatTry(prices.current)
	if ($('shopLivePriceOld')) {
		$('shopLivePriceOld').hidden = !prices.discounted
		$('shopLivePriceOld').textContent = prices.discounted ? formatTry(prices.old) : ''
	}
}

function updateShopStageImage() {
	if (!shopState.crop || !shopState.imageEl) return
	const crop = shopState.crop
	const frameWidth = SHOP_STAGE_BOX.width
	const scale = frameWidth / crop.w
	const image = $('shopStageImage')
	if (image) {
		image.src = shopState.texture
		image.style.position = 'absolute'
		image.style.maxWidth = 'none'
		image.style.maxHeight = 'none'
		image.style.width = `${shopState.imgWidth * scale}px`
		image.style.height = `${shopState.imgHeight * scale}px`
		image.style.left = `${-crop.x * scale}px`
		image.style.top = `${-crop.y * scale}px`
	}

	const live = $('shopLiveImage')
	if (live) {
		live.src = shopState.texture
		const inv = 1 / crop.w
		live.style.position = 'absolute'
		live.style.maxWidth = 'none'
		live.style.maxHeight = 'none'
		live.style.width = `${shopState.imgWidth * inv * 100}%`
		live.style.height = `${shopState.imgHeight * inv * SHOP_ASPECT * 100}%`
		live.style.left = `${-crop.x * inv * 100}%`
		live.style.top = `${-crop.y * inv * SHOP_ASPECT * 100}%`
	}

	const level = shopZoomLevel()
	if ($('shopZoom')) {
		$('shopZoom').value = String(Math.min(Number($('shopZoom').max), Math.max(1, level)))
	}
	if ($('shopZoomValue')) $('shopZoomValue').textContent = `${level.toFixed(1)}×`
	if ($('shopCropReadout')) {
		$('shopCropReadout').textContent = `${shopState.imgWidth}×${shopState.imgHeight} görsel · kırpılan ${Math.round(crop.w)}×${Math.round(crop.h)} px`
	}
	if ($('shopEditorMeta')) {
		$('shopEditorMeta').textContent = `${shopState.imgWidth}×${shopState.imgHeight} görsel · sürükle, tekerlekle yakınlaştır`
	}
}

function updateShopEditor() {
	updateShopStageImage()
	updateShopLiveFields()
}

function openShopEditorForImage(image, { changed = true, crop = null, status = '' } = {}) {
	shopState.imageEl = image
	shopState.texture = image.datasetUrl || image.src
	shopState.imgWidth = image.naturalWidth || image.width
	shopState.imgHeight = image.naturalHeight || image.height
	shopState.crop = crop || defaultShopCrop(shopState.imgWidth, shopState.imgHeight)
	shopState.changed = changed
	if ($('shopEditor')) $('shopEditor').hidden = false
	if ($('shopImageStatus')) $('shopImageStatus').textContent = status
	updateShopEditor()
}

function closeShopEditor() {
	if ($('shopEditor')) $('shopEditor').hidden = true
	shopState.texture = null
	shopState.imageEl = null
	shopState.imgWidth = 0
	shopState.imgHeight = 0
	shopState.crop = null
	shopState.changed = false
	if ($('shopZoom')) $('shopZoom').value = '1'
	if ($('shopZoomValue')) $('shopZoomValue').textContent = '1.0×'
	if ($('shopImageStatus')) $('shopImageStatus').textContent = ''
}

async function pickShopFile(file) {
	if (!file) return
	if (!String(file.type).startsWith('image/')) return toast('Dosya bir görsel olmalı.', true)
	try {
		const dataUrl = await readAsDataUrl(file)
		const image = await loadImage(dataUrl)
		image.datasetUrl = dataUrl
		openShopEditorForImage(image, { changed: true, status: 'Yeni görsel seçildi; kırpıp kaydet.' })
	} catch (error) {
		toast(error.message, true)
	}
}

function exportShopImage() {
	if (!shopState.crop || !shopState.imageEl) return null
	const canvas = document.createElement('canvas')
	canvas.width = 800
	canvas.height = 500
	const context = canvas.getContext('2d')
	if (!context) return null
	const crop = shopState.crop
	context.fillStyle = '#0c151f'
	context.fillRect(0, 0, canvas.width, canvas.height)
	context.drawImage(shopState.imageEl, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height)
	return canvas.toDataURL('image/jpeg', 0.88)
}

function resetShopForm() {
	shopState.editingId = null
	if ($('shopProductId')) $('shopProductId').value = ''
	if ($('shopProductName')) $('shopProductName').value = ''
	if ($('shopProductBadge')) $('shopProductBadge').value = ''
	if ($('shopProductPrice')) $('shopProductPrice').value = ''
	if ($('shopProductSale')) $('shopProductSale').value = ''
	if ($('shopProductDescription')) $('shopProductDescription').value = ''
	if ($('shopProductSort')) $('shopProductSort').value = '0'
	if ($('shopProductActive')) $('shopProductActive').checked = true
	if ($('shopProductFile')) $('shopProductFile').value = ''
	if ($('shopFormTitle')) $('shopFormTitle').textContent = 'Yeni ürün'
	if ($('shopProductSubmit')) $('shopProductSubmit').textContent = 'Ürünü ekle'
	if ($('shopProductCancel')) $('shopProductCancel').hidden = true
	renderShopCategoryOptions()
	closeShopEditor()
	updateShopLiveFields()
}

async function editShopProduct(product) {
	shopState.editingId = product.id
	if ($('shopProductId')) $('shopProductId').value = String(product.id)
	if ($('shopProductName')) $('shopProductName').value = product.name
	if ($('shopProductBadge')) $('shopProductBadge').value = product.badge || ''
	if ($('shopProductPrice')) $('shopProductPrice').value = String(product.price ?? 0)
	if ($('shopProductSale')) $('shopProductSale').value = product.salePrice === null || product.salePrice === undefined ? '' : String(product.salePrice)
	if ($('shopProductDescription')) $('shopProductDescription').value = product.description || ''
	if ($('shopProductSort')) $('shopProductSort').value = String(product.sortOrder ?? 0)
	if ($('shopProductActive')) $('shopProductActive').checked = Boolean(product.active)
	if ($('shopProductFile')) $('shopProductFile').value = ''
	renderShopCategoryOptions(product.categoryId)
	if ($('shopFormTitle')) $('shopFormTitle').textContent = `Ürünü düzenle: ${product.name}`
	if ($('shopProductSubmit')) $('shopProductSubmit').textContent = 'Değişiklikleri kaydet'
	if ($('shopProductCancel')) $('shopProductCancel').hidden = false
	updateShopLiveFields()

	try {
		const image = await loadImage(`/api/shop/image/${product.id}.png?t=${Date.now()}`)
		image.datasetUrl = image.src
		openShopEditorForImage(image, {
			changed: false,
			status: 'Mevcut görsel yüklendi. Kırpmayı değiştirmezsen görsel aynı kalır.',
		})
	} catch {
		closeShopEditor()
	}
	if ($('shopProductForm')) $('shopProductForm').scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function saveShopProduct(event) {
	event.preventDefault()
	const btn = $('shopProductSubmit')
	const id = shopState.editingId
	const priceValue = $('shopProductPrice').value.trim()
	const saleValue = $('shopProductSale').value.trim()
	const body = {
		action: 'shop-product-save',
		id: id || undefined,
		categoryId: Number($('shopProductCategory').value) || 0,
		name: $('shopProductName').value.trim(),
		description: $('shopProductDescription').value.trim(),
		badge: $('shopProductBadge').value.trim(),
		price: priceValue,
		salePrice: saleValue === '' ? null : saleValue,
		sortOrder: Number($('shopProductSort').value) || 0,
		active: $('shopProductActive').checked,
	}

	if (priceValue === '' || !Number.isFinite(Number(priceValue.replace(',', '.')))) {
		return toast('Geçerli bir normal fiyat gir.', true)
	}
	if (saleValue !== '' && Number(saleValue) >= Number(priceValue)) {
		return toast('İndirimli fiyat normal fiyattan küçük olmalı.', true)
	}
	if (!id && !shopState.texture) return toast('Önce ürün görseli seç.', true)
	if (shopState.texture && (!id || shopState.changed)) {
		const image = exportShopImage()
		if (!image) return toast('Görsel kırpılamadı.', true)
		body.image = image
	}

	await busy(btn, async () => {
		try {
			await post(body)
			toast(id ? 'Ürün güncellendi.' : 'Ürün eklendi.')
			resetShopForm()
			await loadShop()
		} catch (error) {
			toast(error.message, true)
		}
	})
}

function renderShopProducts() {
	const grid = $('shopAdminGrid')
	if (!grid) return
	if ($('shopProductCount')) $('shopProductCount').textContent = `${shopState.products.length} ürün`

	grid.replaceChildren(
		...shopState.products.map((product) => {
			const card = el('article', 'shop-admin-card')
			const media = el('div', 'shop-admin-media')
			const image = el('img')
			image.alt = ''
			image.loading = 'lazy'
			image.src = `/api/shop/image/${product.id}.png`
			media.appendChild(image)
			media.appendChild(el('span', 'shop-live-cat', shopCategoryName(product.categoryId)))

			const body = el('div', 'shop-admin-card-body')
			body.appendChild(el('strong', null, product.name))
			const prices = effectivePrices(product.price, product.salePrice)
			const priceRow = el('span', 'shop-admin-price')
			if (prices.discounted) priceRow.appendChild(el('s', null, formatTry(prices.old)))
			priceRow.appendChild(el('b', null, formatTry(prices.current)))
			body.appendChild(priceRow)

			const meta = el('span', 'shop-admin-meta')
			meta.appendChild(badge(product.active ? 'Yayında' : 'Gizli', product.active ? 'ok' : 'muted'))
			meta.appendChild(el('small', null, `Sıra ${product.sortOrder}`))
			body.appendChild(meta)

			const actions = el('div', 'row-actions')
			actions.appendChild(
				button('Düzenle', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					busy(event.currentTarget, async () => {
						try {
							await editShopProduct(product)
						} catch (error) {
							toast(error.message, true)
						}
					})
				}),
			)
			actions.appendChild(
				button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', (event) => {
					if (!window.confirm(`“${product.name}” ürünü silinsin mi?`)) return
					busy(event.currentTarget, async () => {
						try {
							await post({ action: 'shop-product-delete', id: product.id })
							toast('Ürün silindi.')
							if (shopState.editingId === product.id) resetShopForm()
							await loadShop()
						} catch (error) {
							toast(error.message, true)
						}
					})
				}),
			)
			body.appendChild(actions)

			card.appendChild(media)
			card.appendChild(body)
			return card
		}),
	)

	if ($('shopAdminEmpty')) $('shopAdminEmpty').hidden = shopState.products.length > 0
}

async function loadShop() {
	const data = await api('/api/admin?view=shop')
	shopState.categories = data.categories || []
	shopState.products = data.products || []
	renderShopCategories()
	renderShopCategoryOptions(shopState.editingId ? shopState.products.find((p) => p.id === shopState.editingId)?.categoryId : undefined)
	renderShopProducts()
	updateShopLiveFields()
}

function bindShopEditor() {
	const stage = $('shopStage')
	if (!stage) return
	let dragging = null

	stage.addEventListener('pointerdown', (event) => {
		if (!shopState.crop) return
		event.preventDefault()
		dragging = { x: event.clientX, y: event.clientY }
		stage.setPointerCapture(event.pointerId)
		stage.classList.add('is-dragging')
	})

	stage.addEventListener('pointermove', (event) => {
		if (!dragging || !shopState.crop) return
		const dx = event.clientX - dragging.x
		const dy = event.clientY - dragging.y
		if (!dx && !dy) return
		dragging = { x: event.clientX, y: event.clientY }
		const scale = SHOP_STAGE_BOX.width / shopState.crop.w
		shopState.crop = clampShopCrop(
			{
				x: shopState.crop.x - dx / scale,
				y: shopState.crop.y - dy / scale,
				w: shopState.crop.w,
				h: shopState.crop.h,
			},
			shopState.imgWidth,
			shopState.imgHeight,
		)
		shopState.changed = true
		updateShopEditor()
	})

	function endDrag(event) {
		if (!dragging) return
		dragging = null
		stage.classList.remove('is-dragging')
		if (event && stage.hasPointerCapture && stage.hasPointerCapture(event.pointerId)) {
			stage.releasePointerCapture(event.pointerId)
		}
	}
	stage.addEventListener('pointerup', endDrag)
	stage.addEventListener('pointercancel', endDrag)

	stage.addEventListener(
		'wheel',
		(event) => {
			if (!shopState.crop) return
			event.preventDefault()
			const level = shopZoomLevel() * (event.deltaY < 0 ? 1.12 : 1 / 1.12)
			setShopZoom(level)
		},
		{ passive: false },
	)

	stage.addEventListener('keydown', (event) => {
		if (!shopState.crop) return
		const steps = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }
		const step = steps[event.key]
		if (!step) return
		event.preventDefault()
		shopState.crop = clampShopCrop(
			{
				x: shopState.crop.x + step[0],
				y: shopState.crop.y + step[1],
				w: shopState.crop.w,
				h: shopState.crop.h,
			},
			shopState.imgWidth,
			shopState.imgHeight,
		)
		shopState.changed = true
		updateShopEditor()
	})

	$('shopZoom')?.addEventListener('input', () => {
		if (!shopState.crop) return
		setShopZoom(Number($('shopZoom').value) || 1)
	})

	$('shopResetCrop')?.addEventListener('click', () => {
		if (!shopState.imageEl) return
		shopState.crop = defaultShopCrop(shopState.imgWidth, shopState.imgHeight)
		shopState.changed = true
		updateShopEditor()
	})

	document.querySelectorAll('[data-shop-nudge]').forEach((node) => {
		node.addEventListener('click', () => {
			if (!shopState.crop) return
			const steps = { left: [-2, 0], right: [2, 0], up: [0, -2], down: [0, 2] }
			const step = steps[node.dataset.shopNudge] || [0, 0]
			shopState.crop = clampShopCrop(
				{
					x: shopState.crop.x + step[0],
					y: shopState.crop.y + step[1],
					w: shopState.crop.w,
					h: shopState.crop.h,
				},
				shopState.imgWidth,
				shopState.imgHeight,
			)
			shopState.changed = true
			updateShopEditor()
		})
	})

	for (const id of ['shopProductName', 'shopProductDescription', 'shopProductBadge', 'shopProductPrice', 'shopProductSale']) {
		$(id)?.addEventListener('input', updateShopLiveFields)
	}
	$('shopProductCategory')?.addEventListener('change', updateShopLiveFields)
}

/* ---------------- denetim ---------------- */

function dateToSeconds(value, endOfDay = false) {
	if (!value) return null
	const date = new Date(`${value}T${endOfDay ? '23:59:59' : '00:00:00'}`)
	return Number.isNaN(date.getTime()) ? null : Math.floor(date.getTime() / 1000)
}

function auditQuery() {
	const params = new URLSearchParams({ view: 'audit' })
	const actor = $('auditActor')?.value.trim()
	const action = $('auditAction')?.value
	const target = $('auditTarget')?.value.trim()
	const from = dateToSeconds($('auditFrom')?.value)
	const to = dateToSeconds($('auditTo')?.value, true)

	if (actor) params.set('actor', actor)
	if (action) params.set('action', action)
	if (target) params.set('target', target)
	if (from) params.set('from', String(from))
	if (to) params.set('to', String(to))
	return `/api/admin?${params.toString()}`
}

async function loadAudit() {
	const data = await api(auditQuery())

	const select = $('auditAction')
	if (select && select.options.length <= 1 && data.actions?.length) {
		for (const action of data.actions) {
			const option = el('option', null, (ACTION_LABELS[action] || [action])[0])
			option.value = action
			select.appendChild(option)
		}
		if (data.filters?.action) select.value = data.filters.action
	}

	if ($('auditCount')) $('auditCount').textContent = `${data.entries.length} kayıt · yönetici işlemleri`

	$('auditRows').replaceChildren(
		...data.entries.map((entry) => {
			const row = el('tr')
			row.appendChild(el('td', null, formatDate(entry.created_at)))
			const actor = el('td')
			actor.appendChild(el('span', null, entry.actor_global_name || entry.actor_username || entry.actor_discord_id))
			actor.appendChild(el('small', 'cell-sub', entry.actor_discord_id))
			row.appendChild(actor)
			row.appendChild(el('td', null, (ACTION_LABELS[entry.action] || [entry.action])[0]))
			row.appendChild(el('td', null, entry.target || '—'))
			row.appendChild(el('td', null, entry.detail || '—'))
			return row
		}),
	)

	if (!data.entries.length) $('auditRows').appendChild(emptyRow(5, 'Bu filtreye uyan kayıt yok.'))
}

async function resetAudit() {
	for (const id of ['auditActor', 'auditTarget', 'auditFrom', 'auditTo']) {
		if ($(id)) $(id).value = ''
	}
	if ($('auditAction')) $('auditAction').value = ''
	await loadAudit()
}

/* ---------------- sağlık ---------------- */

function checkCard(title, check) {
	const card = el('article', `health-card${check?.ok ? ' is-ok' : ' is-bad'}`)
	const head = el('div', 'health-card-head')
	head.appendChild(el('i'))
	head.appendChild(el('strong', null, title))
	card.appendChild(head)
	card.appendChild(el('p', null, check?.message || 'Kontrol edilmedi.'))
	if (check?.detail) {
		const facts = el('div', 'health-card-facts')
		for (const [key, value] of Object.entries(check.detail)) {
			if (value === null || value === undefined) continue
			facts.appendChild(el('span', null, `${key}: ${value}`))
		}
		card.appendChild(facts)
	}
	return card
}

async function loadHealth() {
	const data = await api('/api/admin?view=health')
	const checks = data.checks || {}

	$('healthGrid').replaceChildren(
		checkCard('Bot tokeni', checks.token),
		checkCard('Sunucu', checks.guild),
		checkCard('Üye rolü', checks.memberRole),
		checkCard('VIP rolü', checks.vipRole),
		checkCard('Duyuru kanalı', checks.channel),
	)

	const stats = data.stats || {}
	$('healthStats').replaceChildren(
		healthPill('Veritabanı', true, `${formatBytes(stats.estimatedBytes)} içerik`),
		healthPill('Aktif oturum', true, `${stats.active_sessions ?? 0}`),
		healthPill('Launcher tokeni', true, `${stats.active_tokens ?? 0}`),
		healthPill('Kullanıcı', true, `${stats.users ?? 0}`),
		healthPill('VIP', true, `${stats.vip_active ?? 0}`),
		healthPill('Üyelik kaydı', (stats.membership_stale ?? 0) === 0, `${stats.membership_rows ?? 0} · ${stats.membership_stale ?? 0} bayat`),
		healthPill('Kuyruk', (stats.queue_pending ?? 0) === 0, `${stats.queue_pending ?? 0} bekliyor`),
	)

	if ($('healthMeta')) {
		$('healthMeta').textContent = data.lastOk
			? `Son başarılı Discord sorgusu: ${formatDate(data.lastOk.at)} (${data.lastOk.label || '—'})`
			: 'Henüz başarılı Discord sorgusu kaydedilmedi.'
	}

	$('healthConfig').replaceChildren(
		checkCard('Sunucu ID', { ok: Boolean(data.config?.guildId), message: data.config?.guildId || 'tanımlı değil' }),
		checkCard('Üye rolü ID', {
			ok: Boolean(data.config?.memberRoleId),
			message: data.config?.memberRoleId || 'tanımlı değil',
		}),
		checkCard('VIP rolü ID', { ok: Boolean(data.config?.vipRoleId), message: data.config?.vipRoleId || 'ayarlanmadı' }),
		checkCard('Duyuru kanalı ID', {
			ok: Boolean(data.config?.announceChannelId),
			message: data.config?.announceChannelId || 'ayarlanmadı',
		}),
	)
}

/* ---------------- olaylar ---------------- */

for (const tab of document.querySelectorAll('.admin-nav-item')) {
	tab.addEventListener('click', () => switchView(tab.dataset.view))
}
for (const link of document.querySelectorAll('[data-goto]')) {
	link.addEventListener('click', () => switchView(link.dataset.goto))
}
$('refresh')?.addEventListener('click', () => switchView(currentView))
$('ingameNew')?.addEventListener('click', () => {
	switchView('servers')
	resetServerForm()
	$('serverIngame').checked = true
	$('serverIngame').dataset.confirmed = '1'
	if ($('serverPublished')) {
		$('serverPublished').checked = true
		$('serverPublished').disabled = true
	}
	$('serverFormTitle').textContent = 'Yeni sponsor sunucu'
	$('serverName')?.focus()
})

$('userSearch')?.addEventListener('submit', async (event) => {
	event.preventDefault()
	try {
		await loadUsers($('userQuery')?.value || '')
	} catch (error) {
		toast(error.message, true)
	}
})

$('selectAllUsers')?.addEventListener('change', (event) => {
	for (const box of $('userRows').querySelectorAll('input[type="checkbox"]')) {
		box.checked = event.target.checked
		if (box.checked) bulkSelection.add(box.dataset.id)
		else bulkSelection.delete(box.dataset.id)
	}
	updateBulkBar()
})

$('bulkBan')?.addEventListener('click', (event) => runBulk('ban', event.currentTarget))
$('bulkUnban')?.addEventListener('click', (event) => runBulk('unban', event.currentTarget))
$('bulkSessions')?.addEventListener('click', (event) => runBulk('kill-sessions', event.currentTarget))
$('bulkClear')?.addEventListener('click', () => {
	bulkSelection = new Set()
	for (const box of $('userRows').querySelectorAll('input[type="checkbox"]')) box.checked = false
	updateBulkBar()
	syncSelectAll()
})

$('vipForm')?.addEventListener('submit', grantVip)
$('vipLifetime')?.addEventListener('change', (event) => {
	$('vipDays').disabled = event.target.checked
})

$('shopCategoryForm')?.addEventListener('submit', saveShopCategory)
$('shopCategoryCancel')?.addEventListener('click', resetShopCategoryForm)
$('shopProductForm')?.addEventListener('submit', saveShopProduct)
$('shopProductCancel')?.addEventListener('click', resetShopForm)
$('shopProductFile')?.addEventListener('change', () => {
	const file = $('shopProductFile').files?.[0]
	if (!file) return
	pickShopFile(file).catch((error) => toast(error.message, true))
})
bindShopEditor()

$('refreshMembership')?.addEventListener('click', (event) =>
	busy(event.currentTarget, async () => {
		try {
			const result = await post({ action: 'refresh-membership' })
			toast(`${result.updated} kayıt yenilendi.`)
			await loadMembership()
		} catch (error) {
			toast(error.message, true)
		}
	}),
)

$('releaseForm')?.addEventListener('submit', saveRelease)
$('releaseReset')?.addEventListener('click', resetReleaseForm)

$('queueForm')?.addEventListener('submit', createQueueItem)
$('queueSettingsForm')?.addEventListener('submit', saveQueueSettings)
$('queueSettingsToggle')?.addEventListener('click', () => {
	const form = $('queueSettingsForm')
	if (form) form.hidden = !form.hidden
})
$('queueReload')?.addEventListener('click', () => loadQueue())

$('announceForm')?.addEventListener('submit', createAnnouncement)

$('newsForm')?.addEventListener('submit', saveNews)
$('newsCancel')?.addEventListener('click', resetNewsForm)
$('serverForm')?.addEventListener('submit', saveServer)
$('serverCancel')?.addEventListener('click', resetServerForm)
$('serverDuration')?.addEventListener('change', updateServerDurationFields)
$('serverIngame')?.addEventListener('change', (event) => {
	const box = event.currentTarget
	const name = ($('serverName')?.value || '').trim() || 'Bu sunucu'
	if (box.checked) {
		const ok = window.confirm(
			`"${name}" sponsor sunucu olarak işaretlensin mi?\n\nSponsor sunucular launcher'ın Sunucular sekmesinde öne çıkar ve her kurulumun oyun içi multiplayer listesine kalıcı (silinemez) eklenir.`,
		)
		if (!ok) {
			box.checked = false
			delete box.dataset.confirmed
			return
		}
		box.dataset.confirmed = '1'
		if ($('serverPublished')) $('serverPublished').checked = true
	} else {
		delete box.dataset.confirmed
	}
	if ($('serverPublished')) $('serverPublished').disabled = box.checked
})
$('serverName')?.addEventListener('input', () => {
	if ($('serverIngame')?.checked) delete $('serverIngame').dataset.confirmed
})
$('auditFilters')?.addEventListener('submit', async (event) => {
	event.preventDefault()
	try {
		await loadAudit()
	} catch (error) {
		toast(error.message, true)
	}
})
$('auditReset')?.addEventListener('click', resetAudit)

$('healthReload')?.addEventListener('click', () => loadHealth())

$('capeFile')?.addEventListener('change', () => {
	const file = $('capeFile').files?.[0]
	if (!file) {
		closeCapeEditor()
		return
	}
	pickCapeFile(file).catch((error) => toast(error.message, true))
})
$('capeForm')?.addEventListener('submit', (event) => {
	event.preventDefault()
	saveCape()
})
bindCapeEditor()

if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', () => void boot(), { once: true })
} else {
	void boot()
}




