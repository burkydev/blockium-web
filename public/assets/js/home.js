'use strict'

/**
 * Ana sayfa: Discord daveti, duyurular, sunucular, haberler ve pelerin
 * galerisi yalnızca gerçek API yanıtlarından doldurulur. Veri yoksa uydurulmaz.
 * Kurulum (installer) bilgisi site.js içindeki ortak yükleyici tarafından gelir.
 */
;(function () {
	const B = window.Blockium
	if (!B) return

	function el(tag, className, text) {
		const node = document.createElement(tag)
		if (className) node.className = className
		if (text !== undefined && text !== null) node.textContent = text
		return node
	}

	function safeUrl(value, { httpsOnly = false } = {}) {
		if (typeof value !== 'string' || !value.trim()) return null
		try {
			const url = new URL(value.trim())
			if (url.protocol !== 'https:') return null
			if (httpsOnly && url.protocol !== 'https:') return null
			return url.toString()
		} catch {
			return null
		}
	}

	function setText(selector, text) {
		document.querySelectorAll(selector).forEach((node) => {
			node.textContent = text
		})
	}

	/* ---------- Discord daveti ---------- */

	function setGuildIcon(data) {
		const host = document.querySelector('[data-discord-icon]')
		if (!host) return
		host.replaceChildren()
		const fallback = () => {
			host.replaceChildren(document.createTextNode('B'))
		}
		const iconUrl =
			data?.icon && data?.guildId
				? `https://cdn.discordapp.com/icons/${encodeURIComponent(data.guildId)}/${encodeURIComponent(data.icon)}.png?size=128`
				: null
		if (!iconUrl) return fallback()
		const image = document.createElement('img')
		image.alt = ''
		image.width = 52
		image.height = 52
		image.loading = 'lazy'
		image.addEventListener('error', fallback)
		image.src = iconUrl
		host.appendChild(image)
	}

	async function loadInvite() {
		try {
			const data = await B.fetchJsonRetry('/api/discord/invite')
			const inviteUrl = safeUrl(data?.inviteUrl, { httpsOnly: true })
			if (inviteUrl) {
				document.querySelectorAll('[data-invite-link]').forEach((link) => {
					link.href = inviteUrl
				})
			}

			setGuildIcon(data)
			setText('[data-invite="guild"]', data?.guildName || 'Blockium')

			const desc = document.querySelector('[data-invite="description"]')
			if (desc) {
				const text = typeof data?.description === 'string' ? data.description.trim() : ''
				desc.textContent = text || 'Duyurular, sürüm notları ve destek için Discord sunucumuz.'
			}

			const hasMembers = typeof data?.memberCount === 'number'
			const hasOnline = typeof data?.onlineCount === 'number'
			setText('[data-invite="members-value"]', hasMembers ? B.formatNumber(data.memberCount) : '—')
			setText('[data-invite="online-value"]', hasOnline ? B.formatNumber(data.onlineCount) : '—')
		} catch {
			setText('[data-invite="members-value"]', '—')
			setText('[data-invite="online-value"]', '—')
		}
	}

	/* ---------- duyurular ---------- */

	function renderAnnouncements(announcements) {
		const host = document.getElementById('announceList')
		const section = document.getElementById('duyurular')
		if (!host || !section) return
		host.replaceChildren()

		if (!announcements.length) {
			section.hidden = true
			return
		}
		section.hidden = false

		for (const item of announcements) {
			const article = el('article', 'news-item')
			const meta = el('div', 'news-meta')
			meta.appendChild(el('span', 'news-badge', 'Duyuru'))
			if (item.createdAt) meta.appendChild(el('span', null, B.formatShortDate(item.createdAt)))
			article.appendChild(meta)
			article.appendChild(el('h4', 'news-title', item.title || ''))
			if (item.body) article.appendChild(el('p', 'news-body', item.body))
			host.appendChild(article)
		}
	}

	async function loadAnnouncements() {
		const host = document.getElementById('announceList')
		if (!host) return
		try {
			const data = await B.fetchJsonRetry('/api/announcements')
			renderAnnouncements(Array.isArray(data?.announcements) ? data.announcements : [])
		} catch {
			// Duyuru bölümü kapalı kalır; şerit de site.js tarafından gizlenir.
		}
	}

	/* ---------- sunucular ---------- */

	function renderServers(servers) {
		const host = document.getElementById('serverList')
		if (!host) return
		host.replaceChildren()
		setText('[data-servers-count]', servers.length ? `${servers.length} sunucu` : '')

		if (!servers.length) {
			host.appendChild(el('p', 'empty-note', 'Şu an yayında sunucu yok.'))
			return
		}

		for (const server of servers) {
			const item = el('article', 'server-item')
			const head = el('h4', 'server-name')
			head.appendChild(document.createTextNode(server.name || 'Sunucu'))
			if (server.tag) head.appendChild(el('span', 'server-tag', server.tag))
			if (server.ingame) head.appendChild(el('span', 'server-tag server-tag--sponsor', 'Sponsor'))
			item.appendChild(head)

			if (server.address) {
				const row = el('div', 'server-addr-row')
				row.appendChild(el('span', 'server-address', server.address))
				const copy = el('button', 'server-copy', 'Kopyala')
				copy.type = 'button'
				copy.setAttribute('data-copy', server.address)
				// Sponsor sunucularda kopyalama sayısı panelde görünür.
				if (server.ingame && server.id) {
					copy.setAttribute('data-sponsor-event', String(server.id))
					copy.setAttribute('data-sponsor-kind', 'copy')
				}
				copy.setAttribute('aria-label', `${server.name || 'Sunucu'} adresini kopyala`)
				row.appendChild(copy)
				item.appendChild(row)
			}

			if (server.description) {
				item.appendChild(el('p', 'server-desc', server.description))
			}
			host.appendChild(item)
		}
	}

	async function loadServers() {
		const host = document.getElementById('serverList')
		if (!host) return
		try {
			const data = await B.fetchJsonRetry('/api/launcher/servers')
			renderServers(Array.isArray(data?.servers) ? data.servers : [])
		} catch {
			host.replaceChildren(el('p', 'error-note', 'Sunucu listesi şu an alınamıyor.'))
		}
	}

	/* ---------- haberler ---------- */

	function renderNews(news) {
		const host = document.getElementById('newsList')
		if (!host) return
		host.replaceChildren()
		setText('[data-news-count]', news.length ? `${news.length} haber` : '')

		if (!news.length) {
			host.appendChild(el('p', 'empty-note', 'Şu an yayında haber yok.'))
			return
		}

		for (const item of news) {
			const article = el('article', 'news-item')
			const meta = el('div', 'news-meta')
			if (item.badge) meta.appendChild(el('span', 'news-badge', item.badge))
			if (item.createdAt) meta.appendChild(el('span', null, B.formatShortDate(item.createdAt)))
			article.appendChild(meta)
			article.appendChild(el('h4', 'news-title', item.title || ''))
			if (item.body) article.appendChild(el('p', 'news-body', item.body))
			host.appendChild(article)
		}
	}

	async function loadNews() {
		const host = document.getElementById('newsList')
		if (!host) return
		try {
			const data = await B.fetchJsonRetry('/api/launcher/news')
			renderNews(Array.isArray(data?.news) ? data.news : [])
		} catch {
			host.replaceChildren(el('p', 'error-note', 'Haberler şu an alınamıyor.'))
		}
	}

	/* ---------- pelerin galerisi ---------- */

	function buildCapeTile(cape, { link = false } = {}) {
		const tile = document.createElement(link ? 'a' : 'button')
		tile.className = 'cape-tile'
		if (link) {
			tile.href = '/hesap/#pelerinler'
			tile.setAttribute('aria-label', `${cape.name || 'Pelerin'} pelerinini hesabında seç`)
		} else {
			tile.type = 'button'
		}
		if (cape.equipped) tile.classList.add('is-equipped')

		const frame = el('span', 'cape-frame')
		const image = document.createElement('img')
		image.alt = ''
		image.loading = 'lazy'
		image.decoding = 'async'
		image.addEventListener('load', () => B.applyCapeCrop(image, cape))
		image.src = cape.url
		B.applyCapeCrop(image, cape)
		frame.appendChild(image)

		const name = el('span', 'cape-name')
		name.appendChild(document.createTextNode(cape.name || 'Pelerin'))
		if (cape.equipped) name.appendChild(el('span', 'cape-state', 'Kuşanıldı'))

		tile.appendChild(frame)
		tile.appendChild(name)
		return tile
	}

	async function loadCapes() {
		const host = document.getElementById('capeGrid')
		if (!host) return
		try {
			const data = await B.fetchJsonRetry('/api/capes')
			const capes = Array.isArray(data?.capes) ? data.capes : []
			host.replaceChildren()

			if (!capes.length) {
				const empty = el('li', 'empty-note', 'Galeride henüz pelerin yok.')
				empty.style.gridColumn = '1 / -1'
				host.appendChild(empty)
				setText('[data-capes-count]', '')
				return
			}

			const visible = capes.slice(0, 12)
			for (const cape of visible) {
				const item = document.createElement('li')
				item.appendChild(buildCapeTile(cape, { link: true }))
				host.appendChild(item)
			}
			setText(
				'[data-capes-count]',
				capes.length > visible.length
					? `${capes.length} pelerin · tümü hesabında`
					: `${capes.length} pelerin`,
			)
		} catch {
			host.replaceChildren()
			const error = el('p', 'error-note', 'Pelerin galerisi şu an alınamıyor.')
			error.style.gridColumn = '1 / -1'
			host.appendChild(error)
		}
	}

	window.BlockiumHome = { buildCapeTile }

	void loadInvite()
	void loadAnnouncements()
	void loadServers()
	void loadNews()
	void loadCapes()
})()
