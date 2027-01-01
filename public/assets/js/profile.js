'use strict'

/**
 * Herkese açık topluluk profili (/u/kullanici). Tüm veriler
 * GET /api/profile/:username yanıtından gelir; istemcide uydurma değer yoktur.
 */
;(() => {
	const B = window.Blockium
	const $ = (id) => document.getElementById(id)
	const loading = $('profileLoading')
	const errorBox = $('profileError')
	const errorText = $('profileErrorText')
	const root = $('profileRoot')
	const pageTitle = $('profilePageTitle')
	const pageLead = $('profilePageLead')

	const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/
	const BADGE_COLORS = new Set(['gold', 'navy', 'rose', 'amber', 'red', 'green', 'violet'])
	const ACCENTS = new Set(['gold', 'sky', 'rose', 'emerald', 'violet', 'amber'])
	const NOTICES = new Set(['info', 'success', 'warning', 'event'])

	function el(tag, className, text) {
		const node = document.createElement(tag)
		if (className) node.className = className
		if (text !== undefined && text !== null) node.textContent = text
		return node
	}

	function initialFor(name) {
		const parts = String(name || '?')
			.trim()
			.split(/[\s._-]+/)
			.filter(Boolean)
		if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase()
		return String(name || '?').trim().slice(0, 1).toUpperCase() || '?'
	}

	function formatNumber(value) {
		const n = Number(value) || 0
		return new Intl.NumberFormat('tr-TR').format(n)
	}

	function formatDate(seconds) {
		const n = Number(seconds) || 0
		if (!n) return '—'
		try {
			return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium' }).format(new Date(n * 1000))
		} catch {
			return '—'
		}
	}

	function badgeIcon(icon) {
		if (window.BlockiumBadgeIcons?.create) return window.BlockiumBadgeIcons.create(icon)
		return el('span', 'badge-inline-icon')
	}

	function badgeCard(badge, big) {
		const card = el('article', `badge-card badge-card--${BADGE_COLORS.has(badge.color) ? badge.color : 'gold'}`)
		if (big) card.classList.add('badge-card--showcase')
		const ico = el('span', 'badge-card-icon')
		ico.setAttribute('aria-hidden', 'true')
		ico.appendChild(badgeIcon(badge.icon))
		card.appendChild(ico)
		const body = el('div', 'badge-card-body')
		body.appendChild(el('strong', null, badge.name || badge.id))
		if (badge.description) body.appendChild(el('p', null, badge.description))
		card.appendChild(body)
		return card
	}

	function showError(message) {
		if (loading) loading.hidden = true
		if (root) root.hidden = true
		if (errorText && message) errorText.textContent = message
		if (errorBox) errorBox.hidden = false
		document.title = 'Profil bulunamadı — Blockium'
	}

	function render(profile, meta) {
		const name = profile.globalName || profile.username || 'Blockium kullanıcısı'
		const username = profile.username || ''
		const accent = ACCENTS.has(profile.accent) ? profile.accent : 'gold'

		document.title = `${name} (@${username}) — Blockium`
		if (pageTitle) pageTitle.textContent = name
		if (pageLead) pageLead.textContent = `@${username} · Blockium topluluk profili`

		const wrap = el('div', 'profile-page')
		const card = el('article', `profile-card accent-${accent}`)

		// VIP olmayan profillerde düz krem zemin; görsel yalnızca VIP üyelikte.
		const cover = el('div', 'profile-banner')
		if (profile.vip && profile.bannerUrl) {
			const bannerImage = el('img', 'profile-banner-image')
			bannerImage.alt = ''
			bannerImage.decoding = 'async'
			bannerImage.addEventListener('error', () => bannerImage.remove())
			bannerImage.src = profile.bannerUrl
			cover.appendChild(bannerImage)
		}
		card.appendChild(cover)

		const body = el('div', 'profile-body')
		const identity = el('div', 'profile-identity')

		const avatar = el('span', 'avatar profile-avatar')
		avatar.setAttribute('aria-hidden', 'true')
		const image = document.createElement('img')
		image.alt = ''
		const fallback = el('span', null, initialFor(name))
		if (profile.avatarUrl) {
			image.onerror = () => {
				image.hidden = true
				image.removeAttribute('src')
				fallback.hidden = false
			}
			image.src = profile.avatarUrl
			fallback.hidden = true
			avatar.appendChild(image)
		}
		avatar.appendChild(fallback)
		identity.appendChild(avatar)

		const names = el('div', 'profile-names')
		names.appendChild(el('h1', 'profile-name', name))
		names.appendChild(el('p', 'profile-handle', `@${username}`))
		const tags = el('div', 'tag-row')
		for (const label of Array.isArray(profile.roles) ? profile.roles : []) {
			if (label) tags.appendChild(el('span', 'ptag', label))
		}
		if (profile.vip) {
			tags.appendChild(
				el(
					'span',
					'ptag ptag--vip',
					profile.vipTier || 'VIP',
				),
			)
		}
		names.appendChild(tags)
		identity.appendChild(names)

		const copyButton = el('button', 'btn btn--ghost btn--sm', 'Bağlantıyı kopyala')
		copyButton.type = 'button'
		copyButton.addEventListener('click', async () => {
			const url = `${window.location.origin}/u/${encodeURIComponent(username)}/`
			const ok = B?.copyText ? await B.copyText(url) : false
			if (B?.showNotice) B.showNotice(ok ? 'Profil bağlantısı kopyalandı.' : 'Bağlantı kopyalanamadı.', !ok)
		})
		identity.appendChild(copyButton)
		body.appendChild(identity)

		const bio = el('p', 'profile-bio')
		if (profile.bio) {
			bio.textContent = profile.bio
		} else {
			bio.classList.add('is-empty')
			bio.textContent = 'Bu üye henüz bir biyografi eklemedi.'
		}
		body.appendChild(bio)

		const stats = el('dl', 'profile-stats')
		const statItems = [
			['Günlük seri', `${formatNumber(profile.streak?.current || 0)} gün`],
			['En uzun seri', `${formatNumber(profile.streak?.longest || 0)} gün`],
			['Davet edilen', formatNumber(profile.invited || 0)],
			['Jeton', formatNumber(profile.tokens || 0)],
			['Pelerin', profile.equippedCape?.name || 'Yok'],
			[
				'Katılım',
				meta?.joinedYear ? `${meta.joinedYear}` : formatDate(profile.createdAt),
			],
		]
		for (const [label, value] of statItems) {
			const cell = el('div', 'profile-stat')
			cell.appendChild(el('dt', null, label))
			cell.appendChild(el('dd', null, value))
			stats.appendChild(cell)
		}
		body.appendChild(stats)

		if (profile.vip) {
			const vipNote = el('p', 'profile-vip-note')
			const untilText = profile.vipLifetime
				? 'ömür boyu'
				: profile.vipUntil
					? `${formatDate(profile.vipUntil)} tarihine kadar`
					: ''
			vipNote.textContent = `${profile.vipTier || 'VIP'} üyelik${untilText ? ` · ${untilText}` : ''}`
			body.appendChild(vipNote)
		}

		card.appendChild(body)
		wrap.appendChild(card)

		const badges = Array.isArray(profile.badges) ? profile.badges : []
		const owned = new Map(badges.map((badge) => [badge.id, badge]))
		const showcase = (Array.isArray(profile.showcase) ? profile.showcase : [])
			.map((id) => owned.get(id))
			.filter(Boolean)

		const showcaseSection = el('section', 'profile-section')
		const showcaseHead = el('div', 'profile-section-head')
		showcaseHead.appendChild(el('h2', null, 'Vitrin'))
		showcaseHead.appendChild(el('span', 'section-count', showcase.length ? `${showcase.length} rozet` : ''))
		showcaseSection.appendChild(showcaseHead)
		if (showcase.length) {
			const grid = el('div', 'badge-grid badge-grid--showcase')
			for (const badge of showcase) grid.appendChild(badgeCard(badge, true))
			showcaseSection.appendChild(grid)
		} else {
			showcaseSection.appendChild(el('p', 'empty-note', 'Bu üye vitrinine henüz rozet eklemedi.'))
		}
		wrap.appendChild(showcaseSection)

		const allSection = el('section', 'profile-section')
		const allHead = el('div', 'profile-section-head')
		allHead.appendChild(el('h2', null, 'Rozetler'))
		allHead.appendChild(el('span', 'section-count', badges.length ? `${badges.length} kazanıldı` : ''))
		allSection.appendChild(allHead)
		if (badges.length) {
			const grid = el('div', 'badge-grid')
			for (const badge of badges) grid.appendChild(badgeCard(badge))
			allSection.appendChild(grid)
		} else {
			allSection.appendChild(el('p', 'empty-note', 'Henüz rozet kazanılmadı.'))
		}
		wrap.appendChild(allSection)

		if (root) {
			root.replaceChildren(wrap)
			root.hidden = false
		}
		if (loading) loading.hidden = true
		if (errorBox) errorBox.hidden = true
	}

	async function load() {
		const params = new URLSearchParams(window.location.search)
		let raw = window.location.pathname.replace(/^\/u\/?/, '').replace(/\/+$/, '')
		try {
			raw = decodeURIComponent(raw)
		} catch {
			/* bozuk kodlama doğrulamada reddedilir */
		}
		const username = raw || params.get('u') || ''
		if (!USERNAME_RE.test(username)) {
			showError('Bu kullanıcı adına ait bir Blockium profili yok.')
			return
		}
		try {
			const response = await fetch(`/api/profile/${encodeURIComponent(username)}`, {
				credentials: 'same-origin',
				headers: { accept: 'application/json' },
			})
			const data = await response.json().catch(() => ({}))
			if (!response.ok || !data?.profile) {
				showError(response.status === 404 ? 'Bu kullanıcı adına ait bir Blockium profili yok.' : data?.error || 'Profil şu an yüklenemiyor.')
				return
			}
			render(data.profile, data.meta || {})
		} catch {
			showError('Profil şu an yüklenemiyor. Bağlantını kontrol edip tekrar dene.')
		}
	}

	void load()
})()
