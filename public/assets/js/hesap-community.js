'use strict'

/**
 * Hesap paneli topluluk bölümleri (v3): profil tasarımı, rozetler, günlük seri,
 * jeton cüzdanı, davetler ve bildirim merkezi.
 *
 * Tüm veriler GET /api/community yanıtından gelir; yazma işlemleri
 * POST /api/community üzerinden yapılır. İstemcide uydurma değer yoktur.
 */
;(() => {
	const $ = (id) => document.getElementById(id)
	const B = window.Blockium

	const refs = {
		form: $('communityProfileForm'),
		bio: $('communityBio'),
		bioCount: $('bioCount'),
		bannerPreview: $('bannerPreview'),
		bannerPreviewImage: $('bannerPreviewImage'),
		bannerPreviewEmpty: $('bannerPreviewEmpty'),
		bannerHint: $('bannerHint'),
		bannerActions: $('bannerActions'),
		bannerPick: $('bannerPick'),
		bannerInput: $('bannerInput'),
		bannerRemove: $('bannerRemove'),
		bannerOk: $('bannerOk'),
		bannerError: $('bannerError'),
		bannerCropModal: $('bannerCropModal'),
		bannerCropStage: $('bannerCropStage'),
		bannerCropImage: $('bannerCropImage'),
		bannerCropZoom: $('bannerCropZoom'),
		bannerCropError: $('bannerCropError'),
		bannerCropCancel: $('bannerCropCancel'),
		bannerCropApply: $('bannerCropApply'),
		accentGrid: $('accentGrid'),
		showcasePicker: $('showcasePicker'),
		profileOk: $('communityProfileOk'),
		profileError: $('communityProfileError'),
		profileSubmit: $('communityProfileSubmit'),
		publicProfileLink: $('publicProfileLink'),
		badgeGrid: $('badgeGrid'),
		badgeCount: $('badgeCount'),
		badgeEmpty: $('badgeEmpty'),
		streakPanel: $('streakPanel'),
		streakClaim: $('streakClaim'),
		streakStatus: $('streakStatus'),
		walletBalance: $('walletBalance'),
		walletHistory: $('walletHistory'),
		walletEmpty: $('walletEmpty'),
		referralCode: $('referralCode'),
		referralLink: $('referralLink'),
		referralCopy: $('referralCopy'),
		referralStats: $('referralStats'),
		referralRecent: $('referralRecent'),
		referralEmpty: $('referralEmpty'),
		referralStatus: $('referralStatus'),
		referralLead: $('referralLead'),
		notificationList: $('notificationList'),
		notificationEmpty: $('notificationEmpty'),
		notifReadAll: $('notifReadAll'),
		notificationStatus: $('notificationStatus'),
		notifNavCount: $('notifNavCount'),
	}

	const BADGE_COLORS = new Set(['gold', 'navy', 'rose', 'amber', 'red', 'green', 'violet'])
	const BANNER_TYPES = ['image/png', 'image/jpeg', 'image/webp']
	const BANNER_MAX_INPUT_BYTES = 8 * 1024 * 1024
	const KIND_LABELS = {
		info: 'Bilgi',
		success: 'Başarılı',
		warning: 'Uyarı',
		event: 'Etkinlik',
	}
	const WALLET_KIND_LABELS = {
		streak: 'Günlük seri',
		referral: 'Davet',
		admin: 'Yönetici',
		adjust: 'Düzeltme',
		spend: 'Harcama',
	}

	let state = null
	let profileLoading = false
	let busy = false
	let bannerBusy = false
	let claimBusy = false
	let notifBusy = false

	/* ------------------------------ yardımcılar ------------------------------ */

	function el(tag, className, text) {
		const node = document.createElement(tag)
		if (className) node.className = className
		if (text !== undefined && text !== null) node.textContent = text
		return node
	}

	function badgeIcon(icon) {
		if (window.BlockiumBadgeIcons?.create) return window.BlockiumBadgeIcons.create(icon)
		return el('span', 'badge-inline-icon')
	}

	function clear(node) {
		if (node) node.replaceChildren()
	}

	function showStatus(node, message, ok) {
		if (!node) return
		if (!message) {
			node.textContent = ''
			node.hidden = true
			return
		}
		node.textContent = message
		node.hidden = false
		if (node.classList.contains('form-ok') || node.classList.contains('form-error')) {
			node.classList.toggle('form-ok', Boolean(ok))
			node.classList.toggle('form-error', !ok)
		}
	}

	function clearProfileMsgs() {
		showStatus(refs.profileOk, '')
		showStatus(refs.profileError, '')
	}

	function notifyOk(message) {
		if (B?.showNotice) B.showNotice(message)
	}

	function notifyErr(message) {
		if (B?.showNotice) B.showNotice(message, true)
	}

	function formatNumber(value) {
		return new Intl.NumberFormat('tr-TR').format(Number(value) || 0)
	}

	function formatSigned(value) {
		const n = Number(value) || 0
		return `${n > 0 ? '+' : ''}${formatNumber(n)}`
	}

	function formatDateTime(seconds) {
		const n = Number(seconds) || 0
		if (!n) return '—'
		try {
			return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(
				new Date(n * 1000),
			)
		} catch {
			return '—'
		}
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

	function safeLink(raw) {
		const value = String(raw || '').trim()
		if (!value) return null
		if (value.startsWith('/') && !value.startsWith('//')) return value
		if (/^https:\/\//i.test(value)) return value
		return null
	}

	async function requestCommunity(method, body) {
		const options = {
			method,
			credentials: 'same-origin',
			headers: { accept: 'application/json' },
		}
		if (body !== undefined) {
			options.headers['content-type'] = 'application/json'
			options.body = JSON.stringify(body)
		}
		const response = await fetch('/api/community', options)
		const data = await response.json().catch(() => ({}))
		if (!response.ok) {
			const error = new Error(data?.error || 'İşlem tamamlanamadı.')
			error.status = response.status
			error.code = data?.code
			throw error
		}
		return data
	}

	function applyState(next) {
		state = next
		if (refs.publicProfileLink && state?.profilePath) {
			refs.publicProfileLink.href = state.profilePath
			refs.publicProfileLink.textContent = state.profilePath
		}
		renderProfileForm()
		renderBannerEditor()
		renderBadges()
		renderStreak()
		renderWallet()
		renderReferral()
		renderNotifications()
	}

	function resetCommunity() {
		state = null
		clearProfileMsgs()
		showStatus(refs.bannerOk, '')
		showStatus(refs.bannerError, '')
		showStatus(refs.streakStatus, '')
		showStatus(refs.referralStatus, '')
		showStatus(refs.notificationStatus, '')
		if (refs.bio) refs.bio.value = ''
		if (refs.bioCount) refs.bioCount.textContent = '0'
		if (refs.bannerPreviewImage) {
			refs.bannerPreviewImage.hidden = true
			refs.bannerPreviewImage.removeAttribute('src')
		}
		if (refs.bannerPreviewEmpty) refs.bannerPreviewEmpty.hidden = false
		if (refs.bannerActions) refs.bannerActions.hidden = true
		if (refs.bannerInput) refs.bannerInput.disabled = true
		if (refs.bannerRemove) refs.bannerRemove.hidden = true
		clear(refs.accentGrid)
		clear(refs.showcasePicker)
		clear(refs.badgeGrid)
		if (refs.badgeCount) refs.badgeCount.textContent = ''
		if (refs.badgeEmpty) refs.badgeEmpty.hidden = true
		clear(refs.streakPanel)
		if (refs.streakClaim) refs.streakClaim.disabled = true
		if (refs.walletBalance) refs.walletBalance.textContent = '—'
		clear(refs.walletHistory)
		if (refs.walletEmpty) refs.walletEmpty.hidden = true
		if (refs.referralCode) refs.referralCode.textContent = '—'
		if (refs.referralLink) refs.referralLink.value = ''
		clear(refs.referralStats)
		clear(refs.referralRecent)
		if (refs.referralEmpty) refs.referralEmpty.hidden = true
		clear(refs.notificationList)
		if (refs.notificationEmpty) refs.notificationEmpty.hidden = true
		if (refs.notifReadAll) refs.notifReadAll.disabled = true
		if (refs.notifNavCount) refs.notifNavCount.hidden = true
	}

	/* --------------------------- profil tasarımı --------------------------- */

	function selectedShowcase() {
		if (!refs.showcasePicker) return []
		return Array.from(refs.showcasePicker.querySelectorAll('input[type="checkbox"]:checked'))
			.map((input) => input.value)
			.slice(0, 3)
	}

	function syncShowcasePicker() {
		if (!refs.showcasePicker) return
		const checked = refs.showcasePicker.querySelectorAll('input[type="checkbox"]:checked').length
		refs.showcasePicker.querySelectorAll('.showcase-option').forEach((label) => {
			const input = label.querySelector('input[type="checkbox"]')
			if (!input) return
			label.classList.toggle('is-selected', input.checked)
			const disabled = !input.checked && checked >= 3
			input.disabled = disabled
			label.classList.toggle('is-disabled', disabled)
		})
	}

	function renderProfileForm() {
		if (!state?.profile) return
		const profile = state.profile

		if (refs.bio) {
			refs.bio.value = profile.bio || ''
			if (refs.bioCount) refs.bioCount.textContent = String(refs.bio.value.length)
		}

		if (refs.accentGrid) {
			clear(refs.accentGrid)
			for (const theme of state.accentThemes || []) {
				const label = el('label', 'theme-option')
				const input = document.createElement('input')
				input.type = 'radio'
				input.name = 'profileAccent'
				input.value = theme.id
				input.checked = theme.id === profile.accent
				const swatch = el('span', `theme-swatch theme-swatch--${theme.id}`)
				swatch.setAttribute('aria-hidden', 'true')
				label.append(input, swatch, el('span', null, theme.label))
				refs.accentGrid.appendChild(label)
			}
		}

		if (refs.showcasePicker) {
			clear(refs.showcasePicker)
			const badges = Array.isArray(state.badges) ? state.badges : []
			const showcase = new Set(Array.isArray(profile.showcase) ? profile.showcase.slice(0, 3) : [])
			if (!badges.length) {
				refs.showcasePicker.appendChild(
					el('p', 'empty-note', 'Vitrine rozet ekleyebilmek için önce rozet kazanmalısın.'),
				)
			} else {
				for (const badge of badges) {
					const label = el('label', 'showcase-option')
					const input = document.createElement('input')
					input.type = 'checkbox'
					input.value = badge.id
					input.checked = showcase.has(badge.id)
					const iconWrap = el('span', 'badge-inline-icon')
					iconWrap.setAttribute('aria-hidden', 'true')
					iconWrap.appendChild(badgeIcon(badge.icon))
					label.append(input, iconWrap, el('span', null, badge.name || badge.id))
					refs.showcasePicker.appendChild(label)
				}
				syncShowcasePicker()
			}
		}
		clearProfileMsgs()
	}

	async function submitProfile(event) {
		event.preventDefault()
		if (profileLoading || !state) return
		clearProfileMsgs()

		const bio = String(refs.bio?.value || '').trim()
		if (bio.length > 280) {
			showStatus(refs.profileError, 'Biyografi en fazla 280 karakter olabilir.', false)
			return
		}
		const accent =
			refs.accentGrid?.querySelector('input[name="profileAccent"]:checked')?.value ||
			state.profile.accent ||
			'gold'
		const showcase = selectedShowcase()

		profileLoading = true
		if (refs.profileSubmit) refs.profileSubmit.disabled = true
		try {
			const data = await requestCommunity('POST', {
				action: 'profile-save',
				profile: { bio, accent, showcase },
			})
			if (data?.state) applyState(data.state)
			else if (data?.profile && state) {
				state.profile = { ...state.profile, ...data.profile }
				renderProfileForm()
			}
			showStatus(refs.profileOk, 'Profil tasarımın kaydedildi.', true)
			notifyOk('Profil tasarımın kaydedildi.')
		} catch (error) {
			showStatus(refs.profileError, error.message || 'Profil kaydedilemedi.', false)
			notifyErr(error.message || 'Profil kaydedilemedi.')
		} finally {
			profileLoading = false
			if (refs.profileSubmit) refs.profileSubmit.disabled = false
		}
	}

	/* --------------------------- VIP banner düzenleyici --------------------------- */

	function renderBannerEditor() {
		if (!state) return
		const isVip = Boolean(state.vip)
		const bannerUrl = state.profile?.bannerUrl || null
		if (refs.bannerPreviewImage) {
			if (isVip && bannerUrl) {
				refs.bannerPreviewImage.src = bannerUrl
				refs.bannerPreviewImage.hidden = false
			} else {
				refs.bannerPreviewImage.hidden = true
				refs.bannerPreviewImage.removeAttribute('src')
			}
		}
		if (refs.bannerPreviewEmpty) {
			refs.bannerPreviewEmpty.hidden = isVip && Boolean(bannerUrl)
			refs.bannerPreviewEmpty.textContent = isVip
				? 'Henüz banner görseli seçmedin.'
				: 'Banner görseli yalnızca VIP üyelere açıktır.'
		}
		if (refs.bannerHint) {
			refs.bannerHint.textContent = isVip
				? 'Görsel seçtiğinde kırpma ekranı açılır; istediğin bölümü seçip kaydedersin. Banner profil kartının arkasında 3:1 oranında görünür.'
				: 'VIP üyeler kendi banner görsellerini yükleyebilir; profilinde düz krem zemin görünür.'
		}
		if (refs.bannerActions) refs.bannerActions.hidden = !isVip
		if (refs.bannerRemove) refs.bannerRemove.hidden = !(isVip && bannerUrl)
		if (refs.bannerInput && !bannerBusy) refs.bannerInput.disabled = !isVip
	}

	const bannerCrop = { image: null, zoom: 1, x: 0, y: 0, drag: null }

	function bannerCropGeometry() {
		const image = bannerCrop.image
		const stage = refs.bannerCropStage
		if (!image || !stage) return null
		const sw = stage.clientWidth
		const sh = stage.clientHeight
		if (!sw || !sh) return null
		const cover = Math.max(sw / image.naturalWidth, sh / image.naturalHeight)
		const scale = cover * bannerCrop.zoom
		return { sw, sh, scale, dw: image.naturalWidth * scale, dh: image.naturalHeight * scale }
	}

	function clampBannerCrop() {
		const g = bannerCropGeometry()
		if (!g) return
		const minX = Math.min(0, g.sw - g.dw)
		const minY = Math.min(0, g.sh - g.dh)
		bannerCrop.x = Math.min(0, Math.max(minX, bannerCrop.x))
		bannerCrop.y = Math.min(0, Math.max(minY, bannerCrop.y))
	}

	function renderBannerCrop() {
		const g = bannerCropGeometry()
		const node = refs.bannerCropImage
		if (!g || !node) return
		node.style.width = `${g.dw}px`
		node.style.height = `${g.dh}px`
		node.style.transform = `translate(${bannerCrop.x}px, ${bannerCrop.y}px)`
	}

	function centerBannerCrop() {
		const g = bannerCropGeometry()
		if (!g) return
		bannerCrop.x = (g.sw - g.dw) / 2
		bannerCrop.y = (g.sh - g.dh) / 2
		clampBannerCrop()
		renderBannerCrop()
	}

	function setBannerCropZoom(next, anchorX, anchorY) {
		const g = bannerCropGeometry()
		if (!g) return
		const ax = typeof anchorX === 'number' ? anchorX : g.sw / 2
		const ay = typeof anchorY === 'number' ? anchorY : g.sh / 2
		const sourceX = (ax - bannerCrop.x) / g.scale
		const sourceY = (ay - bannerCrop.y) / g.scale
		bannerCrop.zoom = Math.min(3, Math.max(1, next))
		if (refs.bannerCropZoom) refs.bannerCropZoom.value = String(bannerCrop.zoom)
		const nextGeometry = bannerCropGeometry()
		if (!nextGeometry) return
		bannerCrop.x = ax - sourceX * nextGeometry.scale
		bannerCrop.y = ay - sourceY * nextGeometry.scale
		clampBannerCrop()
		renderBannerCrop()
	}

	function closeBannerCrop() {
		bannerCrop.image = null
		bannerCrop.drag = null
		if (refs.bannerCropModal) refs.bannerCropModal.hidden = true
		if (refs.bannerCropImage) {
			refs.bannerCropImage.removeAttribute('src')
			refs.bannerCropImage.removeAttribute('style')
		}
		refs.bannerCropStage?.classList.remove('is-dragging')
		showStatus(refs.bannerCropError, '')
	}

	function endBannerCropDrag(event) {
		if (!bannerCrop.drag) return
		if (event && event.pointerId !== undefined && event.pointerId !== bannerCrop.drag.id) return
		try {
			refs.bannerCropStage?.releasePointerCapture?.(bannerCrop.drag.id)
		} catch {
			// Pointer yakalama zaten bırakılmış olabilir.
		}
		bannerCrop.drag = null
		refs.bannerCropStage?.classList.remove('is-dragging')
	}

	async function openBannerCrop(file) {
		if (!file || !state?.vip) return
		showStatus(refs.bannerOk, '')
		showStatus(refs.bannerError, '')
		showStatus(refs.bannerCropError, '')
		if (!BANNER_TYPES.includes(file.type)) {
			showStatus(refs.bannerError, 'Yalnızca PNG, JPEG veya WebP görsel yükleyebilirsin.', false)
			return
		}
		if (file.size > BANNER_MAX_INPUT_BYTES) {
			showStatus(refs.bannerError, 'Seçtiğin dosya 8 MB sınırını aşıyor.', false)
			return
		}
		if (bannerBusy) return
		let dataUrl = ''
		let image
		try {
			// CSP img-src yalnızca 'self' ve data: izin verir; blob: URL engellenir.
			dataUrl = await new Promise((resolve, reject) => {
				const reader = new FileReader()
				reader.onload = () => resolve(String(reader.result || ''))
				reader.onerror = () => reject(new Error('Görsel açılamadı.'))
				reader.readAsDataURL(file)
			})
			image = await new Promise((resolve, reject) => {
				const node = new Image()
				node.onload = () => resolve(node)
				node.onerror = () => reject(new Error('Görsel açılamadı.'))
				node.src = dataUrl
			})
			if (!image.naturalWidth || !image.naturalHeight) throw new Error('Görsel okunamadı.')
		} catch (error) {
			showStatus(refs.bannerError, error.message || 'Görsel açılamadı.', false)
			return
		}
		bannerCrop.image = image
		bannerCrop.zoom = 1
		bannerCrop.drag = null
		if (refs.bannerCropZoom) refs.bannerCropZoom.value = '1'
		if (refs.bannerCropImage) {
			refs.bannerCropImage.removeAttribute('style')
			refs.bannerCropImage.src = dataUrl
		}
		if (refs.bannerCropModal) refs.bannerCropModal.hidden = false
		requestAnimationFrame(() => {
			if (!bannerCrop.image) return
			centerBannerCrop()
			refs.bannerCropApply?.focus()
		})
	}

	function buildBannerJpeg() {
		const image = bannerCrop.image
		const g = bannerCropGeometry()
		if (!image || !g) throw new Error('Görsel kırpılamadı.')
		const width = 1200
		const height = 400
		const sourceW = g.sw / g.scale
		const sourceH = g.sh / g.scale
		const sourceX = Math.max(0, Math.min(image.naturalWidth - sourceW, (0 - bannerCrop.x) / g.scale))
		const sourceY = Math.max(0, Math.min(image.naturalHeight - sourceH, (0 - bannerCrop.y) / g.scale))
		const canvas = document.createElement('canvas')
		canvas.width = width
		canvas.height = height
		const ctx = canvas.getContext('2d')
		if (!ctx) throw new Error('Görsel işlenemedi.')
		ctx.fillStyle = '#f5efe3'
		ctx.fillRect(0, 0, width, height)
		ctx.imageSmoothingEnabled = true
		ctx.imageSmoothingQuality = 'high'
		ctx.drawImage(image, sourceX, sourceY, sourceW, sourceH, 0, 0, width, height)
		return canvas.toDataURL('image/jpeg', 0.86)
	}

	async function applyBannerCrop() {
		if (!bannerCrop.image || bannerBusy) return
		showStatus(refs.bannerCropError, '')
		let dataUrl = ''
		try {
			dataUrl = buildBannerJpeg()
		} catch (error) {
			showStatus(refs.bannerCropError, error.message || 'Görsel kırpılamadı.', false)
			return
		}
		closeBannerCrop()
		await uploadBannerData(dataUrl)
	}

	async function uploadBannerData(dataUrl) {
		if (!dataUrl || !state?.vip) return
		showStatus(refs.bannerOk, '')
		showStatus(refs.bannerError, '')
		if (bannerBusy) return
		bannerBusy = true
		refs.bannerPick?.classList.add('is-busy')
		if (refs.bannerInput) refs.bannerInput.disabled = true
		if (refs.bannerRemove) refs.bannerRemove.disabled = true
		try {
			const data = await requestCommunity('POST', { action: 'banner-upload', dataUrl })
			if (data?.state) applyState(data.state)
			showStatus(refs.bannerOk, 'Banner görselin güncellendi.', true)
			notifyOk('Banner görselin güncellendi.')
		} catch (error) {
			showStatus(refs.bannerError, error.message || 'Banner yüklenemedi.', false)
			notifyErr(error.message || 'Banner yüklenemedi.')
			if (error?.code === 'vip_required') void loadCommunity(true)
		} finally {
			bannerBusy = false
			refs.bannerPick?.classList.remove('is-busy')
			if (refs.bannerRemove) refs.bannerRemove.disabled = false
			renderBannerEditor()
		}
	}

	async function clearBanner() {
		if (bannerBusy || !state?.vip || !state.profile?.bannerUrl) return
		showStatus(refs.bannerOk, '')
		showStatus(refs.bannerError, '')
		bannerBusy = true
		if (refs.bannerRemove) refs.bannerRemove.disabled = true
		try {
			const data = await requestCommunity('POST', { action: 'banner-remove' })
			if (data?.state) applyState(data.state)
			showStatus(refs.bannerOk, 'Banner görselin kaldırıldı.', true)
			notifyOk('Banner görselin kaldırıldı.')
		} catch (error) {
			showStatus(refs.bannerError, error.message || 'Banner kaldırılamadı.', false)
			notifyErr(error.message || 'Banner kaldırılamadı.')
		} finally {
			bannerBusy = false
			if (refs.bannerRemove) refs.bannerRemove.disabled = false
			renderBannerEditor()
		}
	}

	/* -------------------------------- rozetler -------------------------------- */

	function badgeCard(badge, owned) {
		const color = BADGE_COLORS.has(badge.color) ? badge.color : 'gold'
		const card = el('article', `badge-card badge-card--${color}${owned ? '' : ' is-locked'}`)
		const icon = el('span', 'badge-card-icon')
		icon.setAttribute('aria-hidden', 'true')
		icon.appendChild(badgeIcon(badge.icon))
		card.appendChild(icon)
		const body = el('div', 'badge-card-body')
		body.appendChild(el('strong', null, badge.name || badge.id))
		if (badge.description) body.appendChild(el('p', null, badge.description))
		body.appendChild(el('span', 'badge-card-meta', owned ? 'Kazanıldı' : 'Henüz kazanılmadı'))
		card.appendChild(body)
		return card
	}

	function renderBadges() {
		if (!state) return
		const owned = new Map((state.badges || []).map((badge) => [badge.id, badge]))
		const catalog = Array.isArray(state.badgeCatalog) ? state.badgeCatalog : []
		if (refs.badgeCount) refs.badgeCount.textContent = `${owned.size}/${catalog.length}`
		if (!refs.badgeGrid) return
		clear(refs.badgeGrid)
		if (!catalog.length) {
			if (refs.badgeEmpty) {
				refs.badgeEmpty.textContent = 'Rozet kataloğu yüklenemedi.'
				refs.badgeEmpty.hidden = false
			}
			return
		}
		if (refs.badgeEmpty) refs.badgeEmpty.hidden = true
		// Önce kazanılanlar, sonra kilitli olanlar.
		const ordered = [
			...catalog.filter((badge) => owned.has(badge.id)),
			...catalog.filter((badge) => !owned.has(badge.id)),
		]
		for (const badge of ordered) {
			const isOwned = owned.has(badge.id)
			refs.badgeGrid.appendChild(badgeCard(isOwned ? owned.get(badge.id) : badge, isOwned))
		}
	}

	/* ------------------------------ günlük seri ------------------------------ */

	function renderStreak() {
		if (!state) return
		const streak = state.streak || {}
		if (refs.streakPanel) {
			clear(refs.streakPanel)
			const cells = [
				['Güncel seri', `${formatNumber(streak.current)} gün`, streak.current ? 'Devam ediyor' : 'Henüz başlamadı'],
				['En uzun seri', `${formatNumber(streak.longest)} gün`, 'Rekorun'],
				[
					'Bugünkü ödül',
					streak.canClaim ? `+${formatNumber(streak.reward)}` : '—',
					streak.canClaim ? 'Jeton alabilirsin' : 'Yarın tekrar gel',
				],
				['Toplam alım', `${formatNumber(streak.totalClaims)}`, 'Kehribar gün sayısı'],
			]
			for (const [label, value, hint] of cells) {
				const cell = el('div', 'streak-cell')
				cell.appendChild(el('span', null, label))
				cell.appendChild(el('strong', null, value))
				cell.appendChild(el('small', null, hint))
				refs.streakPanel.appendChild(cell)
			}
		}
		if (refs.streakClaim) {
			refs.streakClaim.disabled = claimBusy || !streak.canClaim
			refs.streakClaim.textContent = claimBusy
				? 'Alınıyor…'
				: streak.canClaim
					? `Günlük ödülü al (+${formatNumber(streak.reward)} jeton)`
					: 'Bugün alındı'
			if (streak.canClaim && !claimBusy) {
				refs.streakClaim.textContent = `Günlük ödülü al (+${formatNumber(streak.reward)} jeton)`
			}
		}
		if (refs.streakStatus && streak.canClaim) {
			const next = Number(streak.nextStreak) || 1
			refs.streakStatus.textContent = `Bugünkü ödülünü alırsan serin ${formatNumber(next)} güne çıkar.`
		} else if (refs.streakStatus && streak.lastClaimDay) {
			refs.streakStatus.textContent = `Son alım: ${streak.lastClaimDay}. Yarın yeni ödül için tekrar gel.`
		}
	}

	async function claimStreak() {
		if (claimBusy || !state || !state.streak?.canClaim) return
		claimBusy = true
		if (refs.streakClaim) refs.streakClaim.disabled = true
		try {
			const data = await requestCommunity('POST', { action: 'streak-claim' })
			if (data?.state) applyState(data.state)
			const reward = Number(data?.reward) || 0
			const streak = data?.streak
			showStatus(
				refs.streakStatus,
				reward
					? `+${formatNumber(reward)} jeton kazandın!${streak?.current ? ` Serin: ${formatNumber(streak.current)} gün.` : ''}`
					: 'Günlük ödülün alındı.',
			)
			notifyOk(`Günlük ödülün alındı: +${formatNumber(reward)} jeton.`)
		} catch (error) {
			showStatus(refs.streakStatus, error.message || 'Günlük ödül alınamadı.')
			notifyErr(error.message || 'Günlük ödül alınamadı.')
			// Seri durumu değişmiş olabilir; yeniden yükle.
			void loadCommunity(true)
		} finally {
			claimBusy = false
			if (state) {
				if (refs.streakClaim) {
					refs.streakClaim.disabled = !state.streak?.canClaim
					if (!state.streak?.canClaim) refs.streakClaim.textContent = 'Bugün alındı'
				}
			}
		}
	}

	/* -------------------------------- cüzdan -------------------------------- */

	function renderWallet() {
		if (!state?.wallet) return
		const wallet = state.wallet
		if (refs.walletBalance) refs.walletBalance.textContent = formatNumber(wallet.balance)
		const history = Array.isArray(wallet.history) ? wallet.history : []
		if (refs.walletHistory) {
			clear(refs.walletHistory)
			for (const item of history) {
				const row = el('li', 'community-list-item')
				const main = el('div', 'community-list-item-main')
				const kindLabel = WALLET_KIND_LABELS[item.kind] || item.kind || 'İşlem'
				main.appendChild(el('strong', null, item.detail || kindLabel))
				main.appendChild(el('small', null, `${kindLabel} · ${formatDateTime(item.createdAt)}`))
				const amount = Number(item.amount) || 0
				const side = el(
					'span',
					`community-list-item-side ${amount >= 0 ? 'amount-plus' : 'amount-minus'}`,
					`${formatSigned(amount)} jeton`,
				)
				row.append(main, side)
				refs.walletHistory.appendChild(row)
			}
		}
		if (refs.walletEmpty) refs.walletEmpty.hidden = history.length > 0
	}

	/* -------------------------------- davetler -------------------------------- */

	function renderReferral() {
		if (!state?.referral) return
		const referral = state.referral
		if (refs.referralCode) refs.referralCode.textContent = referral.code || '—'

		const origin = window.location.origin
		const link = referral.link ? `${origin}${referral.link}` : referral.code ? `${origin}/hesap/?ref=${referral.code}` : ''
		if (refs.referralLink) refs.referralLink.value = link
		if (refs.referralCopy) refs.referralCopy.disabled = !link

		if (refs.referralLead) {
			refs.referralLead.textContent = `Arkadaşlarını davet et: sen ${formatNumber(referral.rewardReferrer)} jeton, davet ettiğin kişi ${formatNumber(referral.rewardReferred)} jeton kazanır.`
		}

		if (refs.referralStats) {
			clear(refs.referralStats)
			const stats = [
				['Davet edilen', formatNumber(referral.invited)],
				['Kazanılan jeton', formatNumber(referral.earned)],
			]
			for (const [label, value] of stats) {
				const cell = el('div', 'streak-cell')
				cell.appendChild(el('span', null, label))
				cell.appendChild(el('strong', null, value))
				refs.referralStats.appendChild(cell)
			}
		}

		const recent = Array.isArray(referral.recent) ? referral.recent : []
		if (refs.referralRecent) {
			clear(refs.referralRecent)
			for (const item of recent) {
				const row = el('li', 'community-list-item')
				const main = el('div', 'community-list-item-main')
				const name = item.globalName || item.username || 'Bilinmeyen'
				main.appendChild(el('strong', null, name))
				const handle = item.username && item.username !== name ? `@${item.username} · ` : ''
				main.appendChild(el('small', null, `${handle}${formatDate(item.createdAt)}`))
				row.append(
					main,
					el('span', 'community-list-item-side amount-plus', `+${formatNumber(item.reward)} jeton`),
				)
				refs.referralRecent.appendChild(row)
			}
		}
		if (refs.referralEmpty) refs.referralEmpty.hidden = recent.length > 0
	}

	async function copyReferral() {
		const link = refs.referralLink?.value || ''
		if (!link) return
		const ok = B?.copyText ? await B.copyText(link) : false
		if (ok) {
			showStatus(refs.referralStatus, 'Davet bağlantın panoya kopyalandı.')
			notifyOk('Davet bağlantın kopyalandı.')
		} else {
			showStatus(refs.referralStatus, 'Bağlantı kopyalanamadı; alanı seçip elle kopyalayabilirsin.')
			notifyErr('Bağlantı kopyalanamadı.')
		}
	}

	/* ------------------------------ bildirimler ------------------------------ */

	function updateUnreadCount(count) {
		if (refs.notifNavCount) {
			refs.notifNavCount.textContent = String(count)
			refs.notifNavCount.hidden = !count
		}
		if (refs.notifReadAll) refs.notifReadAll.disabled = notifBusy || !count
	}

	function notificationItem(item) {
		const unread = !item.read
		const row = el('li', `notice-item${unread ? ' is-unread' : ''}`)
		const dot = el('span', 'notice-dot')
		dot.setAttribute('aria-hidden', 'true')
		row.appendChild(dot)

		const body = el('div', 'notice-body')
		body.appendChild(el('strong', null, item.title || 'Bildirim'))
		if (item.body) body.appendChild(el('p', null, item.body))

		const meta = el('div', 'notice-meta')
		const kind = KIND_LABELS[item.kind] ? item.kind : 'info'
		meta.appendChild(el('span', `notice-kind notice-kind--${kind}`, KIND_LABELS[kind] || item.kind))
		if (item.targeted) meta.appendChild(el('span', null, 'Sana özel'))
		meta.appendChild(el('span', null, formatDateTime(item.createdAt)))
		const link = safeLink(item.link)
		if (link) {
			const anchor = el('a', null, 'Bağlantıyı aç')
			anchor.href = link
			if (link.startsWith('https://')) {
				anchor.target = '_blank'
				anchor.rel = 'noopener noreferrer'
			}
			meta.appendChild(anchor)
		}
		body.appendChild(meta)
		row.appendChild(body)

		if (unread) {
			const button = el('button', 'notice-read-btn', 'Okundu')
			button.type = 'button'
			button.setAttribute('data-notif-read', String(item.id))
			button.disabled = notifBusy
			row.appendChild(button)
		}
		return row
	}

	function renderNotifications() {
		if (!state) return
		const items = Array.isArray(state.notifications) ? state.notifications : []
		if (refs.notificationList) {
			clear(refs.notificationList)
			for (const item of items) refs.notificationList.appendChild(notificationItem(item))
		}
		if (refs.notificationEmpty) refs.notificationEmpty.hidden = items.length > 0
		updateUnreadCount(Number(state.unread) || 0)
	}

	async function markRead(id) {
		if (notifBusy) return
		notifBusy = true
		try {
			const data = await requestCommunity('POST', { action: 'notification-read', id })
			if (data?.state) applyState(data.state)
			showStatus(refs.notificationStatus, '')
		} catch (error) {
			showStatus(refs.notificationStatus, error.message || 'Bildirim güncellenemedi.')
			notifyErr(error.message || 'Bildirim güncellenemedi.')
		} finally {
			notifBusy = false
			if (state) updateUnreadCount(Number(state.unread) || 0)
		}
	}

	async function markAllRead() {
		if (notifBusy || !state?.unread) return
		notifBusy = true
		if (refs.notifReadAll) refs.notifReadAll.disabled = true
		if (refs.notificationList) {
			refs.notificationList
				.querySelectorAll('button[data-notif-read]')
				.forEach((button) => (button.disabled = true))
		}
		try {
			const data = await requestCommunity('POST', { action: 'notification-read-all' })
			if (data?.state) applyState(data.state)
			showStatus(refs.notificationStatus, 'Tüm bildirimler okundu olarak işaretlendi.')
		} catch (error) {
			showStatus(refs.notificationStatus, error.message || 'Bildirimler güncellenemedi.')
			notifyErr(error.message || 'Bildirimler güncellenemedi.')
		} finally {
			notifBusy = false
			if (state) updateUnreadCount(Number(state.unread) || 0)
		}
	}

	/* -------------------------------- yükleme -------------------------------- */

	async function loadCommunity(force) {
		if (!force && state) return
		if (!window.BlockiumAccount?.getUser()) {
			resetCommunity()
			return
		}
		try {
			const data = await requestCommunity('GET')
			if (!data?.profile) return
			applyState(data)
		} catch (error) {
			if (error?.status === 401) {
				resetCommunity()
				return
			}
			// Sessiz kalma; kullanıcı tekrar giriş yapınca yeniden denenir.
		}
	}

	/* ------------------------------- olaylar ------------------------------- */

	refs.form?.addEventListener('submit', submitProfile)
	refs.bio?.addEventListener('input', () => {
		if (refs.bioCount) refs.bioCount.textContent = String(refs.bio.value.length)
	})
	refs.showcasePicker?.addEventListener('change', syncShowcasePicker)
	refs.bannerInput?.addEventListener('change', () => {
		const file = refs.bannerInput.files && refs.bannerInput.files[0]
		refs.bannerInput.value = ''
		void openBannerCrop(file)
	})
	refs.bannerRemove?.addEventListener('click', () => void clearBanner())
	refs.bannerCropCancel?.addEventListener('click', () => closeBannerCrop())
	refs.bannerCropApply?.addEventListener('click', () => void applyBannerCrop())
	refs.bannerCropZoom?.addEventListener('input', () => {
		setBannerCropZoom(Number(refs.bannerCropZoom.value) || 1)
	})
	refs.bannerCropModal?.addEventListener('click', (event) => {
		if (event.target === refs.bannerCropModal) closeBannerCrop()
	})
	refs.bannerCropModal?.addEventListener('keydown', (event) => {
		if (event.key === 'Escape') {
			event.preventDefault()
			closeBannerCrop()
			return
		}
		if (!bannerCrop.image) return
		const step = event.shiftKey ? 32 : 12
		if (event.key === 'ArrowLeft') bannerCrop.x -= step
		else if (event.key === 'ArrowRight') bannerCrop.x += step
		else if (event.key === 'ArrowUp') bannerCrop.y -= step
		else if (event.key === 'ArrowDown') bannerCrop.y += step
		else return
		event.preventDefault()
		clampBannerCrop()
		renderBannerCrop()
	})
	refs.bannerCropStage?.addEventListener('pointerdown', (event) => {
		if (!bannerCrop.image || (event.button !== undefined && event.button !== 0)) return
		refs.bannerCropStage.setPointerCapture?.(event.pointerId)
		bannerCrop.drag = {
			id: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			ox: bannerCrop.x,
			oy: bannerCrop.y,
		}
		refs.bannerCropStage.classList.add('is-dragging')
		event.preventDefault()
	})
	refs.bannerCropStage?.addEventListener('pointermove', (event) => {
		if (!bannerCrop.drag || event.pointerId !== bannerCrop.drag.id) return
		bannerCrop.x = bannerCrop.drag.ox + (event.clientX - bannerCrop.drag.x)
		bannerCrop.y = bannerCrop.drag.oy + (event.clientY - bannerCrop.drag.y)
		clampBannerCrop()
		renderBannerCrop()
	})
	refs.bannerCropStage?.addEventListener('pointerup', endBannerCropDrag)
	refs.bannerCropStage?.addEventListener('pointercancel', endBannerCropDrag)
	refs.bannerCropStage?.addEventListener('wheel', (event) => {
		if (!bannerCrop.image) return
		event.preventDefault()
		const rect = refs.bannerCropStage.getBoundingClientRect()
		setBannerCropZoom(
			bannerCrop.zoom - event.deltaY * 0.0015,
			event.clientX - rect.left,
			event.clientY - rect.top,
		)
	}, { passive: false })
	window.addEventListener('resize', () => {
		if (!bannerCrop.image || !refs.bannerCropModal || refs.bannerCropModal.hidden) return
		centerBannerCrop()
	})
	refs.bannerPreviewImage?.addEventListener('error', () => {
		if (refs.bannerPreviewImage) refs.bannerPreviewImage.hidden = true
		if (refs.bannerPreviewEmpty) refs.bannerPreviewEmpty.hidden = false
	})
	refs.streakClaim?.addEventListener('click', () => void claimStreak())
	refs.referralCopy?.addEventListener('click', () => void copyReferral())
	refs.notifReadAll?.addEventListener('click', () => void markAllRead())
	refs.notificationList?.addEventListener('click', (event) => {
		const button = event.target.closest('button[data-notif-read]')
		if (!button) return
		const id = Number(button.getAttribute('data-notif-read'))
		if (Number.isInteger(id) && id > 0) void markRead(id)
	})

	document.addEventListener('blockium:user', (event) => {
		const user = event.detail
		if (user) {
			state = null
			void loadCommunity(true)
		} else {
			resetCommunity()
		}
	})

	// hesap.js yüklemesi bu betikten önce tamamlanmış olabilir; mevcut durumu da kontrol et.
	if (window.BlockiumAccount?.getUser()) void loadCommunity(true)
	else resetCommunity()
})()
