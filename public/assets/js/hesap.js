'use strict'

/**
 * Hesap sayfası: kullanıcı adı + şifre ile giriş/kayıt, Discord girişi,
 * profil, şifre belirleme/değiştirme, oturum yönetimi ve pelerin seçimi.
 * Tüm veriler gerçek API yanıtlarından gelir.
 */
;(function () {
	const B = window.Blockium
	if (!B) return

	const $ = (id) => document.getElementById(id)

	const loading = $('accountLoading')
	const bootError = $('bootError')
	const authCard = $('authCard')
	const dashArea = $('dashArea')

	const loginForm = $('loginForm')
	const registerForm = $('registerForm')
	const loginError = $('loginError')
	const registerError = $('registerError')
	const loginSubmit = $('loginSubmit')
	const registerSubmit = $('registerSubmit')

	const profileForm = $('profileForm')
	const profileOk = $('profileOk')
	const profileError = $('profileError')
	const profileSubmit = $('profileSubmit')

	const passwordForm = $('passwordForm')
	const passwordOk = $('passwordOk')
	const passwordError = $('passwordError')
	const passwordSubmit = $('passwordSubmit')
	const currentPasswordField = $('currentPasswordField')
	const securityStatus = $('securityStatus')
	const sessionsStatus = $('sessionsStatus')

	const capeGrid = $('capeGrid')
	const capesEmpty = $('capesEmpty')
	const capeStatus = $('capeStatus')
	const clearCapeButton = $('clearCape')
	const capesCount = $('capesCount')
	const shopClaimsList = $('shopClaims')
	const shopClaimsEmpty = $('shopClaimsEmpty')
	const shopClaimsCount = $('shopClaimsCount')

	const avatarInput = $('avatarInput')
	const avatarPick = $('avatarPick')
	const avatarRemove = $('avatarRemove')
	const avatarOk = $('avatarOk')
	const avatarError = $('avatarError')

	const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/
	const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp']
	const AVATAR_MAX_INPUT_BYTES = 8 * 1024 * 1024
	const REF_KEY = 'blockium_ref'
	const REF_RE = /^[A-Z0-9]{4,16}$/i
	const DISCORD_LOGIN_URL = '/api/auth/login'

	let user = null
	let account = null
	let selectedCapeId = null
	let capeBusy = false
	let hashScrolled = false

	/* ---------- davet kodu yakalama (?ref=CODE) ---------- */

	function readStoredRef() {
		try {
			const value = window.localStorage.getItem(REF_KEY) || ''
			return REF_RE.test(value.trim()) ? value.trim().toUpperCase() : ''
		} catch {
			return ''
		}
	}

	function storeRef(code) {
		try {
			if (code) window.localStorage.setItem(REF_KEY, code)
			else window.localStorage.removeItem(REF_KEY)
		} catch {
			// Depolama kapalıysa davet kodu yalnızca URL'de kalır.
		}
	}

	function captureReferral() {
		const params = new URLSearchParams(window.location.search)
		const rawRef = params.get('ref')
		if (rawRef && REF_RE.test(rawRef.trim())) {
			const code = rawRef.trim().toUpperCase()
			storeRef(code)
			params.delete('ref')
			const query = params.toString()
			window.history.replaceState(
				{},
				'',
				`${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
			)
		}
		const stored = readStoredRef()
		if (stored) {
			const discordLink = document.querySelector('a[href="/api/auth/login"]')
			if (discordLink) discordLink.href = `${DISCORD_LOGIN_URL}?ref=${encodeURIComponent(stored)}`
		}
	}

	captureReferral()

	/* ---------- küçük yardımcılar ---------- */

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

	function clearMsg(node) {
		if (!node) return
		node.textContent = ''
		node.hidden = true
	}

	function showError(node, message) {
		if (!node) return
		node.textContent = message || ''
		node.hidden = !message
	}

	function showOk(node, message) {
		if (!node) return
		node.textContent = message || ''
		node.hidden = !message
	}

	function setBusy(button, on, busyText) {
		if (!button) return
		if (on) {
			if (!button.dataset.idleLabel) button.dataset.idleLabel = button.textContent
			button.disabled = true
			if (busyText) button.textContent = busyText
		} else {
			button.disabled = false
			if (button.dataset.idleLabel && busyText !== undefined) {
				button.textContent = button.dataset.idleLabel
				delete button.dataset.idleLabel
			}
		}
	}

	async function postJson(url, body) {
		const response = await fetch(url, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'content-type': 'application/json', accept: 'application/json' },
			body: JSON.stringify(body),
		})
		const data = await response.json().catch(() => ({}))
		if (!response.ok) {
			const error = new Error(data?.error || 'İşlem tamamlanamadı.')
			error.status = response.status
			throw error
		}
		return data
	}

	/* ---------- giriş / kayıt sekmeleri ---------- */

	const tabs = Array.from(document.querySelectorAll('[data-auth-tab]'))

	function setTab(name) {
		const active = name === 'register' ? 'register' : 'login'
		tabs.forEach((tab) => {
			const on = tab.dataset.authTab === active
			tab.classList.toggle('is-active', on)
			tab.setAttribute('aria-selected', String(on))
			tab.tabIndex = on ? 0 : -1
		})
		if (loginForm) loginForm.hidden = active !== 'login'
		if (registerForm) registerForm.hidden = active !== 'register'
		clearMsg(loginError)
		clearMsg(registerError)
	}

	tabs.forEach((tab, index) => {
		tab.addEventListener('click', () => setTab(tab.dataset.authTab))
		tab.addEventListener('keydown', (event) => {
			if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
			event.preventDefault()
			const step = event.key === 'ArrowRight' ? 1 : tabs.length - 1
			const next = tabs[(index + step) % tabs.length]
			setTab(next.dataset.authTab)
			next.focus()
		})
	})

	function applyTabFromUrl() {
		const params = new URLSearchParams(window.location.search)
		if (params.get('giris') === '1') setTab('login')
		if (params.get('kayit') === '1') setTab('register')
	}

	loginForm?.addEventListener('submit', async (event) => {
		event.preventDefault()
		clearMsg(loginError)
		const username = $('loginUsername')?.value.trim() || ''
		const password = $('loginPassword')?.value || ''
		if (!username || !password) {
			showError(loginError, 'Kullanıcı adı ve şifre gerekli.')
			return
		}
		if (loginSubmit?.disabled) return
		setBusy(loginSubmit, true, 'Giriş yapılıyor…')
		try {
			await postJson('/api/auth/login', { username, password })
			if ($('loginPassword')) $('loginPassword').value = ''
			await boot({ silent: true })
			if (user) B.showNotice('Giriş yapıldı.')
		} catch (error) {
			showError(
				loginError,
				error.status === 429
					? 'Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar dene.'
					: error.message || 'Giriş yapılamadı.',
			)
		} finally {
			setBusy(loginSubmit, false, true)
		}
	})

	registerForm?.addEventListener('submit', async (event) => {
		event.preventDefault()
		clearMsg(registerError)
		const username = $('registerUsername')?.value.trim() || ''
		const displayName = $('registerDisplayName')?.value.trim() || ''
		const password = $('registerPassword')?.value || ''
		const password2 = $('registerPassword2')?.value || ''

		if (!USERNAME_RE.test(username)) {
			showError(registerError, 'Kullanıcı adı 3-20 karakter olmalı; yalnızca harf, rakam, nokta ve alt çizgi içerebilir.')
			return
		}
		if (password.length < 8) {
			showError(registerError, 'Şifre en az 8 karakter olmalı.')
			return
		}
		if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
			showError(registerError, 'Şifre en az bir harf ve bir rakam içermeli.')
			return
		}
		if (password !== password2) {
			showError(registerError, 'Şifreler birbiriyle eşleşmiyor.')
			return
		}
		if (registerSubmit?.disabled) return
		setBusy(registerSubmit, true, 'Hesap oluşturuluyor…')
		try {
			const ref = readStoredRef()
			await postJson('/api/auth/register', {
				username,
				password,
				displayName: displayName || undefined,
				ref: ref || undefined,
			})
			storeRef('')
			registerForm.reset()
			await boot({ silent: true })
			if (user) B.showNotice('Hesabın oluşturuldu, giriş yapıldı.')
		} catch (error) {
			showError(
				registerError,
				error.status === 429
					? 'Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar dene.'
					: error.message || 'Hesap oluşturulamadı.',
			)
		} finally {
			setBusy(registerSubmit, false, true)
		}
	})

	/* ---------- profil görünümü ---------- */

	function renderAvatar(imageId, fallbackId, currentUser, name) {
		const image = $(imageId)
		const fallback = $(fallbackId)
		if (!image || !fallback) return
		const showFallback = () => {
			image.hidden = true
			image.removeAttribute('src')
			image.onerror = null
			fallback.textContent = initialFor(name)
			fallback.hidden = false
		}
		if (currentUser.avatarUrl) {
			image.onerror = showFallback
			image.alt = ''
			image.src = currentUser.avatarUrl
			image.hidden = false
			fallback.hidden = true
		} else {
			showFallback()
		}
	}

	function renderTags(currentUser) {
		const host = $('displayTags')
		if (!host) return
		host.replaceChildren()
		const list = Array.isArray(currentUser.tags) ? currentUser.tags : []
		for (const tag of list) {
			const label = String(tag?.label || '').trim()
			if (!label) continue
			host.appendChild(el('span', 'owner-tag', label))
		}
		if (currentUser.vip) {
			host.appendChild(el('span', 'owner-tag', currentUser.vipTier || 'VIP'))
		}
	}

	function providerLabel(provider) {
		if (provider === 'discord') return 'Discord hesabı'
		if (provider === 'password') return 'Site hesabı'
		return 'Blockium hesabı'
	}

	function renderUser() {
		if (!user) return
		const name = user.globalName || user.username || 'Blockium kullanıcısı'
		const handle = user.username ? `@${user.username}` : ''

		if ($('displayName')) $('displayName').textContent = name
		if ($('handleLine')) {
			$('handleLine').textContent = handle ? `${handle} · ${providerLabel(user.provider)}` : providerLabel(user.provider)
		}
		if ($('sideName')) $('sideName').textContent = name
		if ($('sideHandle')) $('sideHandle').textContent = handle
		if ($('profileDisplayName') && document.activeElement !== $('profileDisplayName')) {
			$('profileDisplayName').value = user.globalName || ''
		}

		renderTags(user)
		renderAvatar('avatarImage', 'avatarFallback', user, name)
		renderAvatar('sideAvatarImage', 'sideAvatarFallback', user, name)
		updateAvatarControls()
		if ($('adminLink')) $('adminLink').hidden = !user.admin

		if ($('metaVip')) $('metaVip').textContent = user.vip ? user.vipTier || 'VIP' : 'Yok'
		if ($('metaJoined')) $('metaJoined').textContent = user.createdAt ? B.formatShortDate(user.createdAt) : '—'
		if ($('metaStatus')) $('metaStatus').textContent = user.banned ? 'Yasaklı' : 'Aktif'

		// Üst çubuktaki hesap bağlantısını da güncelle.
		document.querySelectorAll('[data-account-link]').forEach((link) => {
			const label = link.querySelector('[data-account-label]') || link
			label.textContent = user.globalName || user.username || 'Hesap'
		})

		document.dispatchEvent(new CustomEvent('blockium:user', { detail: user }))
	}

	/* ---------- hesap bilgisi ve oturumlar ---------- */

	function renderAccount() {
		if (!account) return
		const hasPassword = Boolean(account.hasPassword)

		if ($('pwUsername') && document.activeElement !== $('pwUsername')) {
			$('pwUsername').value = account.username || user?.username || ''
		}
		if (currentPasswordField) currentPasswordField.hidden = !hasPassword
		if ($('passwordLead')) {
			$('passwordLead').textContent = hasPassword
				? 'Şifreni buradan değiştirebilirsin. Kullanıcı adın site ve launcher girişinde kullanılır.'
				: "Launcher'da kullanıcı adı ve şifreyle giriş yapmak için buradan bir şifre belirle."
		}
		if (passwordSubmit) {
			passwordSubmit.textContent = hasPassword ? 'Şifreyi güncelle' : 'Şifre belirle'
			delete passwordSubmit.dataset.idleLabel
		}

		if ($('statSessions')) $('statSessions').textContent = B.formatNumber(account.activeSessions)
		if ($('statLauncher')) $('statLauncher').textContent = B.formatNumber(account.launcherSessions)
		if ($('statPassword')) $('statPassword').textContent = hasPassword ? 'Belirli' : 'Yok'
		if ($('statPasswordNote')) {
			$('statPasswordNote').textContent = hasPassword
				? account.passwordUpdatedAt
					? `Son değişiklik: ${B.formatDate(account.passwordUpdatedAt)}`
					: 'Şifreyle giriş açık'
				: 'Güvenlik bölümünden belirle'
		}
	}

	async function loadAccount() {
		try {
			const data = await B.fetchJsonRetry('/api/account')
			account = data?.account || null
		} catch (error) {
			account = null
			if (error.status === 401) {
				await boot({ silent: true })
				return
			}
			if (sessionsStatus) {
				sessionsStatus.textContent = 'Oturum bilgileri şu an alınamıyor.'
				sessionsStatus.classList.add('is-error')
			}
			return
		}
		if (sessionsStatus) {
			sessionsStatus.textContent = ''
			sessionsStatus.classList.remove('is-error')
		}
		renderAccount()
	}

	/* ---------- profil formu ---------- */

	profileForm?.addEventListener('submit', async (event) => {
		event.preventDefault()
		clearMsg(profileOk)
		clearMsg(profileError)
		const displayName = $('profileDisplayName')?.value.trim() || ''
		if (displayName.length > 40) {
			showError(profileError, 'Görünen ad en fazla 40 karakter olabilir.')
			return
		}
		if (profileSubmit?.disabled) return
		setBusy(profileSubmit, true, 'Kaydediliyor…')
		try {
			const data = await postJson('/api/account', { action: 'profile', displayName })
			if (user) user.globalName = data.displayName ?? null
			renderUser()
			showOk(profileOk, 'Profilin kaydedildi.')
		} catch (error) {
			showError(profileError, error.message || 'Profil kaydedilemedi.')
		} finally {
			setBusy(profileSubmit, false, true)
		}
	})

	/* ---------- profil fotoğrafı ---------- */

	function updateAvatarControls() {
		if (!avatarRemove) return
		avatarRemove.hidden = !user?.hasCustomAvatar
	}

	async function cropToSquareJpeg(file) {
		// CSP img-src yalnızca 'self' ve data: izin verir; blob: URL engellenir.
		const dataUrl = await new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onload = () => resolve(String(reader.result || ''))
			reader.onerror = () => reject(new Error('Görsel açılamadı.'))
			reader.readAsDataURL(file)
		})
		const image = await new Promise((resolve, reject) => {
			const node = new Image()
			node.onload = () => resolve(node)
			node.onerror = () => reject(new Error('Görsel açılamadı.'))
			node.src = dataUrl
		})
		const size = 256
		const side = Math.min(image.naturalWidth, image.naturalHeight)
		if (!side) throw new Error('Görsel okunamadı.')
		const canvas = document.createElement('canvas')
		canvas.width = size
		canvas.height = size
		const ctx = canvas.getContext('2d')
		if (!ctx) throw new Error('Görsel işlenemedi.')
		ctx.fillStyle = '#ffffff'
		ctx.fillRect(0, 0, size, size)
		ctx.imageSmoothingEnabled = true
		ctx.imageSmoothingQuality = 'high'
		ctx.drawImage(
			image,
			(image.naturalWidth - side) / 2,
			(image.naturalHeight - side) / 2,
			side,
			side,
			0,
			0,
			size,
			size,
		)
		return canvas.toDataURL('image/jpeg', 0.88)
	}

	avatarInput?.addEventListener('change', async () => {
		const file = avatarInput.files && avatarInput.files[0]
		avatarInput.value = ''
		if (!file) return
		clearMsg(avatarOk)
		clearMsg(avatarError)
		if (!AVATAR_TYPES.includes(file.type)) {
			showError(avatarError, 'Yalnızca PNG, JPEG veya WebP görsel yükleyebilirsin.')
			return
		}
		if (file.size > AVATAR_MAX_INPUT_BYTES) {
			showError(avatarError, 'Seçtiğin dosya 8 MB sınırını aşıyor.')
			return
		}
		if (avatarPick?.classList.contains('is-busy')) return
		avatarPick?.classList.add('is-busy')
		avatarInput.disabled = true
		try {
			const image = await cropToSquareJpeg(file)
			const data = await postJson('/api/account', { action: 'avatar', image })
			if (user) {
				user.avatarUrl = data.avatarUrl || user.avatarUrl
				user.hasCustomAvatar = true
			}
			renderUser()
			showOk(avatarOk, 'Profil fotoğrafın güncellendi.')
		} catch (error) {
			showError(avatarError, error.message || 'Profil fotoğrafı yüklenemedi.')
		} finally {
			avatarPick?.classList.remove('is-busy')
			avatarInput.disabled = false
		}
	})

	avatarRemove?.addEventListener('click', async () => {
		if (avatarRemove.disabled) return
		clearMsg(avatarOk)
		clearMsg(avatarError)
		avatarRemove.disabled = true
		try {
			await postJson('/api/account', { action: 'remove-avatar' })
			const data = await B.fetchJson('/api/me').catch(() => null)
			if (data?.user) {
				user = data.user
			} else if (user) {
				user.avatarUrl = null
				user.hasCustomAvatar = false
			}
			renderUser()
			showOk(avatarOk, 'Profil fotoğrafı kaldırıldı.')
		} catch (error) {
			showError(avatarError, error.message || 'Profil fotoğrafı kaldırılamadı.')
		} finally {
			avatarRemove.disabled = false
			updateAvatarControls()
		}
	})

	/* ---------- şifre formu ---------- */

	passwordForm?.addEventListener('submit', async (event) => {
		event.preventDefault()
		clearMsg(passwordOk)
		clearMsg(passwordError)
		const username = $('pwUsername')?.value.trim() || ''
		const currentPassword = $('pwCurrent')?.value || ''
		const newPassword = $('pwNew')?.value || ''
		const newPassword2 = $('pwNew2')?.value || ''
		const hasPassword = Boolean(account?.hasPassword)

		if (!USERNAME_RE.test(username)) {
			showError(passwordError, 'Kullanıcı adı 3-20 karakter olmalı; yalnızca harf, rakam, nokta ve alt çizgi içerebilir.')
			return
		}
		if (hasPassword && !currentPassword) {
			showError(passwordError, 'Mevcut şifreni girmelisin.')
			return
		}
		if (newPassword.length < 8) {
			showError(passwordError, 'Yeni şifre en az 8 karakter olmalı.')
			return
		}
		if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
			showError(passwordError, 'Yeni şifre en az bir harf ve bir rakam içermeli.')
			return
		}
		if (newPassword !== newPassword2) {
			showError(passwordError, 'Şifreler birbiriyle eşleşmiyor.')
			return
		}
		if (passwordSubmit?.disabled) return
		setBusy(passwordSubmit, true, 'Kaydediliyor…')
		try {
			const payload = { action: 'password', username, newPassword }
			if (hasPassword) payload.currentPassword = currentPassword
			const data = await postJson('/api/account', payload)
			if ($('pwCurrent')) $('pwCurrent').value = ''
			if ($('pwNew')) $('pwNew').value = ''
			if ($('pwNew2')) $('pwNew2').value = ''
			if ($('pwUsername')) $('pwUsername').value = data.username || username
			if (user) user.username = data.username || user.username
			await loadAccount()
			renderUser()
			showOk(
				passwordOk,
				hasPassword
					? 'Şifren güncellendi. Diğer oturumlar kapatıldı.'
					: "Şifre belirlendi. Artık launcher'da kullanıcı adı ve şifreyle giriş yapabilirsin.",
			)
		} catch (error) {
			showError(passwordError, error.message || 'Şifre kaydedilemedi.')
		} finally {
			setBusy(passwordSubmit, false, true)
		}
	})

	/* ---------- oturum işlemleri ---------- */

	const revokeButton = $('revokeSessions')
	revokeButton?.addEventListener('click', async () => {
		if (revokeButton.disabled) return
		if (!window.confirm('Diğer tüm site oturumların ve launcher girişlerin kapatılsın mı? Bu tarayıcı açık kalır.')) return
		revokeButton.disabled = true
		if (securityStatus) {
			securityStatus.textContent = 'Oturumlar kapatılıyor…'
			securityStatus.classList.remove('is-error', 'is-ok')
		}
		try {
			await postJson('/api/account', { action: 'revoke-sessions' })
			await loadAccount()
			if (securityStatus) {
				securityStatus.textContent = 'Diğer oturumlar kapatıldı.'
				securityStatus.classList.add('is-ok')
			}
		} catch (error) {
			if (securityStatus) {
				securityStatus.textContent = error.message || 'Oturumlar kapatılamadı.'
				securityStatus.classList.add('is-error')
			}
		} finally {
			revokeButton.disabled = false
		}
	})

	const signOutEverywhereButton = $('signOutEverywhere')
	signOutEverywhereButton?.addEventListener('click', async () => {
		if (signOutEverywhereButton.disabled) return
		if (!window.confirm('Bu cihaz dahil tüm oturumların kapatılsın mı? Tekrar giriş yapman gerekecek.')) return
		signOutEverywhereButton.disabled = true
		if (securityStatus) {
			securityStatus.textContent = 'Çıkış yapılıyor…'
			securityStatus.classList.remove('is-error', 'is-ok')
		}
		try {
			await postJson('/api/account', { action: 'sign-out-everywhere' })
			await boot({ silent: true })
			B.showNotice('Tüm oturumlar kapatıldı.')
		} catch (error) {
			if (securityStatus) {
				securityStatus.textContent = error.message || 'Çıkış yapılamadı.'
				securityStatus.classList.add('is-error')
			}
		} finally {
			signOutEverywhereButton.disabled = false
		}
	})

	$('logout')?.addEventListener('click', async (event) => {
		const button = event.currentTarget
		if (button.disabled) return
		button.disabled = true
		try {
			await fetch('/api/me', { method: 'DELETE', credentials: 'same-origin' })
		} catch {
			// Çerez yine de temizlenmemiş olabilir; sayfa yeniden yüklenince durum görülür.
		}
		account = null
		user = null
		await boot({ silent: true })
		B.showNotice('Çıkış yapıldı.')
		button.disabled = false
	})

	/* ---------- pelerinler ---------- */

	function setCapeStatus(message, kind = '') {
		if (!capeStatus) return
		capeStatus.textContent = message || ''
		capeStatus.classList.toggle('is-error', kind === 'error')
		capeStatus.classList.toggle('is-ok', kind === 'ok')
	}

	function buildCapeButton(cape) {
		const button = document.createElement('button')
		button.type = 'button'
		button.className = 'cape-tile'
		if (cape.equipped) button.classList.add('is-equipped')
		button.setAttribute('aria-pressed', String(Boolean(cape.equipped)))
		button.setAttribute(
			'aria-label',
			`${cape.name || 'Pelerin'} pelerinini ${cape.equipped ? 'çıkar' : 'kuşan'}`,
		)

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

		button.appendChild(frame)
		button.appendChild(name)
		button.addEventListener('click', () => void equipCape(cape))
		return button
	}

	function renderCapes(capes) {
		if (!capeGrid) return
		capeGrid.replaceChildren()
		for (const cape of capes) {
			const item = document.createElement('li')
			item.appendChild(buildCapeButton(cape))
			capeGrid.appendChild(item)
		}
		if (capesEmpty) {
			capesEmpty.textContent = 'Galeride henüz pelerin yok.'
			capesEmpty.hidden = capes.length > 0
		}
		if (capesCount) capesCount.textContent = capes.length ? `${capes.length} pelerin` : ''
		if (clearCapeButton) clearCapeButton.hidden = selectedCapeId === null
	}

	async function loadCapes() {
		const data = await B.fetchJsonRetry('/api/capes')
		const capes = Array.isArray(data?.capes) ? data.capes : []
		const equipped = capes.find((cape) => cape.equipped)
		selectedCapeId = equipped ? equipped.id : null
		renderCapes(capes)
	}

	async function loadShopClaims() {
		if (!shopClaimsList) return
		try {
			const data = await B.fetchJsonRetry('/api/shop/claim')
			const claims = Array.isArray(data?.claims) ? data.claims : []
			shopClaimsList.replaceChildren(
				...claims.map((claim) => {
					const item = el('li', 'community-list-item')
					const main = el('div', 'community-list-item-main')
					main.appendChild(el('strong', null, claim.name || 'Ürün'))
					const meta = [claim.categoryName, claim.claimedAt ? B.formatDate(claim.claimedAt) : null]
						.filter(Boolean)
						.join(' · ')
					main.appendChild(el('small', null, meta || 'Mağaza ürünü'))
					item.appendChild(main)
					item.appendChild(el('span', 'community-list-item-side', 'Ücretsiz'))
					return item
				}),
			)
			if (shopClaimsEmpty) {
				shopClaimsEmpty.textContent = 'Henüz mağazadan ürün eklemedin.'
				shopClaimsEmpty.hidden = claims.length > 0
			}
			if (shopClaimsCount) shopClaimsCount.textContent = claims.length ? `${claims.length} ürün` : ''
		} catch {
			if (shopClaimsEmpty) {
				shopClaimsEmpty.textContent = 'Ürünler şu an alınamıyor.'
				shopClaimsEmpty.hidden = false
			}
		}
	}

	async function saveCape(capeId, okMessage, pendingMessage) {
		if (capeBusy) return
		capeBusy = true
		setCapeStatus(pendingMessage)
		try {
			const response = await fetch('/api/capes', {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify({ capeId }),
			})
			const data = await response.json().catch(() => ({}))
			if (!response.ok) throw new Error(data.error || 'Pelerin kaydedilemedi.')
			selectedCapeId = capeId
			await loadCapes()
			setCapeStatus(okMessage, 'ok')
		} catch (error) {
			setCapeStatus(error.message || 'Pelerin kaydedilemedi.', 'error')
		} finally {
			capeBusy = false
		}
	}

	function equipCape(cape) {
		const nextId = cape.equipped ? null : cape.id
		void saveCape(
			nextId,
			nextId === null ? 'Pelerin çıkarıldı.' : `“${cape.name}” kuşanıldı.`,
			nextId === null ? 'Pelerin çıkarılıyor…' : 'Pelerin kuşanılıyor…',
		)
	}

	clearCapeButton?.addEventListener('click', () => {
		if (selectedCapeId === null) return
		void saveCape(null, 'Pelerin çıkarıldı.', 'Pelerin çıkarılıyor…')
	})

	/* ---------- açılış ---------- */

	function focusHashSection() {
		if (hashScrolled) return
		const id = decodeURIComponent(window.location.hash.replace(/^#/, ''))
		if (!id) return
		const target = document.getElementById(id)
		if (!target || !dashArea?.contains(target)) return
		hashScrolled = true
		window.setTimeout(() => target.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60)
	}

	async function boot(options = {}) {
		if (!options.silent) {
			if (loading) loading.hidden = false
			if (bootError) bootError.hidden = true
			if (authCard) authCard.hidden = true
			if (dashArea) dashArea.hidden = true
		}

		let data = null
		try {
			data = await B.fetchJson('/api/me')
		} catch {
			if (loading) loading.hidden = true
			if (options.silent) B.showNotice('Hesap bilgisi şu an alınamadı.', true)
			else if (bootError) bootError.hidden = false
			return
		}

		if (loading) loading.hidden = true
		if (bootError) bootError.hidden = true
		user = data?.user || null

		if (!user) {
			account = null
			if (authCard) authCard.hidden = false
			if (dashArea) dashArea.hidden = true
			clearMsg(avatarOk)
			clearMsg(avatarError)
			applyTabFromUrl()
			document.dispatchEvent(new CustomEvent('blockium:user', { detail: null }))
			return
		}

		if (authCard) authCard.hidden = true
		if (dashArea) dashArea.hidden = false

		renderUser()
		focusHashSection()
		void loadAccount()
		void loadShopClaims()

		try {
			if (capesEmpty) {
				capesEmpty.textContent = 'Pelerinler yükleniyor…'
				capesEmpty.hidden = false
			}
			await loadCapes()
		} catch {
			if (capesEmpty) {
				capesEmpty.textContent = 'Pelerin galerisi şu an alınamıyor.'
				capesEmpty.hidden = false
			}
			setCapeStatus('Pelerinler yüklenemedi.', 'error')
		}
	}

	window.BlockiumAccount = { getUser: () => user }

	$('accountRetry')?.addEventListener('click', () => void boot())
	window.addEventListener('hashchange', focusHashSection)
	void boot()
})()
