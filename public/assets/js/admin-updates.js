'use strict'

/**
 * Admin paneli eklentisi: Launcher Site Güncellemesi, Launcher Güncelleme ve
 * Güvenlik (MFA / roller). admin.js'in global yardımcılarını kullanır.
 */
;(() => {
	const byId = (id) => document.getElementById(id)
	const CHUNK_SIZE = 256 * 1024
	let lastRequestIp = ''

	Object.assign(titles, {
		'site-updates': ['Launcher Site Güncellemesi', 'Siteden indirilen kurucu dosyayı yükle, doğrula ve atomik yayınla.'],
		'launcher-updates': ['Launcher Güncelleme', 'Mevcut kurulumlar için otomatik güncelleme paketi yayınla.'],
		security: ['Güvenlik', 'İki adımlı doğrulama, kritik işlem onayı ve rol yönetimi.'],
	})

	/* ------------------------- yardımcılar ------------------------- */

	const STEPUP_KEY = 'bk_admin_stepup'

	function getStepUp() {
		try {
			const raw = sessionStorage.getItem(STEPUP_KEY)
			if (!raw) return null
			const parsed = JSON.parse(raw)
			if (!parsed.token || parsed.expiresAt * 1000 < Date.now()) return null
			return parsed.token
		} catch {
			return null
		}
	}

	function setStepUp(token, expiresAt) {
		try {
			if (token) sessionStorage.setItem(STEPUP_KEY, JSON.stringify({ token, expiresAt }))
			else sessionStorage.removeItem(STEPUP_KEY)
		} catch {
			/* depolama kapalıysa oturum bellekte kalır */
		}
	}

	async function securePost(body) {
		// Her kritik işlemde adım şifresi yeniden sorulur; önceki token otomatik kullanılmaz.
		const send = async (stepup) => {
			const headers = {}
			if (stepup) headers['X-Admin-Stepup'] = stepup
			const response = await fetch('/api/admin', {
				method: 'POST',
				headers: { 'content-type': 'application/json', ...headers },
				body: JSON.stringify(body),
			})
			const data = await response.json().catch(() => ({}))
			return { response, data }
		}

		let result = await send(null)
		if (result.response.status === 403 && result.data?.code === 'step_up_required') {
			const code = window.prompt('Bu kritik işlem için yönetici adım şifresini (veya 6 haneli doğrulama kodunu) gir:')
			if (!code) {
				const error = new Error('İşlem iptal edildi; yeniden kimlik doğrulaması gerekli.')
				error.status = 403
				throw error
			}
			const verify = await fetch('/api/admin', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'mfa-stepup', code: code.trim(), password: code.trim() }),
			})
			const verified = await verify.json().catch(() => ({}))
			if (!verify.ok || !verified.token) {
				if (verified.code === 'mfa_not_enrolled') {
					toast('Önce Güvenlik bölümünden MFA kurulumunu tamamla.', true)
					await switchView('security')
				} else {
					toast(verified.error || 'Doğrulama başarısız.', true)
				}
				const error = new Error(verified.error || 'Doğrulama gerekli.')
				error.status = 403
				throw error
			}
			setStepUp(null, 0)
			result = await send(verified.token)
		}

		if (!result.response.ok) {
			const error = new Error(result.data?.error || `İstek başarısız (${result.response.status}).`)
			error.status = result.response.status
			throw error
		}
		return result.data
	}

	// Diğer panel eklentileri (admin-community.js) adım şifreli POST'u kullanır.
	window.adminSecurePost = securePost

	const ROLE_LABELS = {
		owner: 'Blockium Geliştiricisi',
		admin: 'Yönetici',
		developer: 'Geliştirici',
		moderator: 'Moderatör',
		editor: 'Editör',
	}

	function roleLabel(role) {
		return ROLE_LABELS[role] ? `${ROLE_LABELS[role]} (${role})` : role
	}

	function bytesToHex(bytes) {
		return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
	}

	async function sha256File(file) {
		const buffer = await file.arrayBuffer()
		const digest = await crypto.subtle.digest('SHA-256', buffer)
		return bytesToHex(digest)
	}

	function bytesToBase64(bytes) {
		let binary = ''
		const step = 0x8000
		for (let i = 0; i < bytes.length; i += step) {
			binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step))
		}
		return btoa(binary)
	}

	function progress(id, ratio) {
		const row = byId(id)
		if (!row) return
		row.hidden = false
		const bar = row.querySelector('span')
		if (bar) bar.style.width = `${Math.max(0, Math.min(100, Math.round(ratio * 100)))}%`
	}

	function publishBadge(row) {
		if (row.active) return badge('Yayında', 'ok')
		if (row.publishedAt) return badge('Eski sürüm', 'warn')
		return badge('Taslak', 'warn')
	}

	async function uploadPackage({ kind, file, version, notes, targetIp, publish, progressId, statusId, submitBtn }) {
		const actions =
			kind === 'site'
				? { init: 'site-release-init', part: 'site-release-part', finish: 'site-release-finish', publish: 'site-release-publish', cancel: 'site-release-cancel' }
				: { init: 'launcher-update-init', part: 'launcher-update-part', finish: 'launcher-update-finish', publish: 'launcher-update-publish', cancel: 'launcher-update-cancel' }

		const status = byId(statusId)
		const setStatus = (text) => {
			if (status) status.textContent = text
		}

		let validationError = null
		if (!file) {
			validationError = 'Dosya seçilmedi.'
		} else if (kind === 'launcher') {
			if (!/\.exe$/i.test(file.name) || /(setup|installer|kurulum)/i.test(file.name)) {
				validationError = 'Kurulum (setup) dosyası değil, launcher uygulama dosyası (.exe) seç (ör. Blockium Launcher.exe).'
			} else if (file.size < 1024 * 1024) {
				validationError = 'Launcher uygulama dosyası en az 1 MB olmalı.'
			} else if (file.size > 160 * 1024 * 1024) {
				validationError = 'Dosya 160 MB sınırından büyük.'
			}
		} else if (file.size < 16 * 1024) {
			validationError = 'Dosya çok küçük.'
		} else if (file.size > 160 * 1024 * 1024) {
			validationError = 'Dosya 160 MB sınırından büyük.'
		}
		if (validationError) {
			setStatus(`Hata: ${validationError}`)
			throw new Error(validationError)
		}

		if (submitBtn) submitBtn.disabled = true
		progress(progressId, 0)
		setStatus('SHA-256 özeti hesaplanıyor…')
		const sha256 = await sha256File(file)
		const parts = Math.ceil(file.size / CHUNK_SIZE)

		let id = null
		try {
			const init = await securePost({
				action: actions.init,
				version,
				notes,
				filename: file.name,
				sizeBytes: file.size,
				sha256,
				parts,
				...(kind === 'launcher' && targetIp ? { targetIp } : {}),
			})
			id = init.id
			if (!id) throw new Error('Sunucu yükleme kimliği döndürmedi.')

			for (let index = 0; index < parts; index += 1) {
				const start = index * CHUNK_SIZE
				const chunk = new Uint8Array(await file.slice(start, Math.min(file.size, start + CHUNK_SIZE)).arrayBuffer())
				await securePost({
					action: actions.part,
					id,
					index,
					data: bytesToBase64(chunk),
				})
				progress(progressId, (index + 1) / (parts + (publish ? 2 : 1)))
				setStatus(`Yükleniyor… ${index + 1}/${parts} parça`)
			}

			setStatus('Sunucuda bütünlük doğrulanıyor…')
			const finish = await securePost({ action: actions.finish, id })
			if (!finish.ok) throw new Error('Doğrulama başarısız.')

			if (publish) {
				progress(progressId, 0.97)
				setStatus('Yayınlanıyor (yeniden kimlik doğrulaması istenebilir)…')
				await securePost({ action: actions.publish, id })
			}
			progress(progressId, 1)
			setStatus(
				kind === 'site'
					? 'Tamamlandı. Site indirme bölümü artık bu sürümü gösteriyor.'
					: finish.signed
						? 'Tamamlandı. Paket imzalandı ve launcher güncelleme ucu bu sürümü sunuyor.'
						: 'Tamamlandı. Paket doğrulandı ve launcher güncelleme ucu bu sürümü sunuyor.',
			)
			toast(publish ? `${version} yayınlandı.` : `${version} taslak olarak yüklendi.`)
		} catch (error) {
			if (id && !/Yayınlanıyor|yayınlandı/i.test(status?.textContent || '')) {
				try {
					await securePost({ action: actions.cancel, id })
				} catch {
					/* temizlik başarısız olsa da asıl hata gösterilir */
				}
			}
			setStatus(`Hata: ${error.message}`)
			throw error
		} finally {
			if (submitBtn) submitBtn.disabled = false
		}
	}

	/* ------------------ A) Site Güncellemesi ------------------ */

	async function loadSiteUpdates() {
		const rows = byId('siteUpdateRows')
		if (!rows) return
		const data = await api('/api/admin?view=site-updates')
		const list = data.releases || []
		byId('siteUpdateCount').textContent = `${list.length} kayıt`
		rows.replaceChildren()
		if (!list.length) {
			const tr = el('tr')
			const td = el('td', 'admin-empty', 'Henüz sürüm yüklenmedi.')
			td.colSpan = 8
			tr.appendChild(td)
			rows.appendChild(tr)
			return
		}
		for (const row of list) {
			const tr = el('tr')
			const version = el('td')
			version.appendChild(el('strong', '', row.version))
			tr.appendChild(version)
			tr.appendChild(el('td', '', row.filename))
			tr.appendChild(el('td', '', formatBytes(row.sizeBytes)))
			const sha = el('td')
			const code = el('code', 'admin-code', row.sha256.slice(0, 16) + '…')
			code.title = row.sha256
			sha.appendChild(code)
			tr.appendChild(sha)
			tr.appendChild(el('td', '', row.uploadedBy))
			tr.appendChild(el('td', '', formatDate(row.uploadedAt)))
			const state = el('td')
			state.appendChild(publishBadge(row))
			tr.appendChild(state)
			const actions = el('td')
			if (!row.active) {
				if (!row.publishedAt) {
					const publishBtn = button('Yayınla', 'admin-btn admin-btn--primary admin-btn--tiny', async (event) => {
						await busy(event.currentTarget, async () => {
							try {
								await securePost({ action: 'site-release-publish', id: row.id })
								toast(`${row.version} yayınlandı.`)
								await loadSiteUpdates()
							} catch (error) {
								toast(error.message, true)
							}
						})
					})
					actions.appendChild(publishBtn)
				}
				const delBtn = button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', async (event) => {
					if (!window.confirm(`${row.version} sürümü silinsin mi?`)) return
					await busy(event.currentTarget, async () => {
						try {
							await securePost({ action: 'site-release-delete', id: row.id })
							toast('Sürüm silindi.')
							await loadSiteUpdates()
						} catch (error) {
							toast(error.message, true)
						}
					})
				})
				actions.appendChild(delBtn)
			}
			tr.appendChild(actions)
			rows.appendChild(tr)
		}
	}

	byId('siteUpdateForm')?.addEventListener('submit', async (event) => {
		event.preventDefault()
		const version = byId('siteUpdateVersion').value.trim()
		const file = byId('siteUpdateFile').files?.[0]
		const notes = byId('siteUpdateNotes').value.trim()
		const publish = byId('siteUpdatePublish').checked
		if (!version || !file) return toast('Sürüm ve dosya gerekli.', true)
		try {
			await uploadPackage({
				kind: 'site',
				file,
				version,
				notes,
				publish,
				progressId: 'siteUpdateProgress',
				statusId: 'siteUpdateStatus',
				submitBtn: byId('siteUpdateSubmit'),
			})
			byId('siteUpdateForm').reset()
			byId('siteUpdatePublish').checked = true
			await loadSiteUpdates()
		} catch (error) {
			toast(error.message, true)
		}
	})
	byId('siteUpdateReload')?.addEventListener('click', () => loadSiteUpdates().catch((e) => toast(e.message, true)))

	/* ------------------ B) Launcher Güncelleme ------------------ */

	async function loadLauncherUpdates() {
		const rows = byId('launcherUpdateRows')
		if (!rows) return
		const data = await api('/api/admin?view=launcher-updates')
		const notice = byId('launcherSigningNotice')
		if (notice) {
			notice.hidden = false
			if (data.signingReady) {
				notice.className = 'admin-alert admin-alert--ok'
				notice.textContent = `İmza imzalama hazır (anahtar kimliği: ${data.keyId || 'v1'}). ${data.publicKey ? 'Launcher açık anahtarı: ' + data.publicKey : 'UPDATE_PUBLIC_KEY tanımlı değil; launcher derlemesine gömülü açık anahtarın ortam değişkeniyle eşleştiğinden emin ol.'}`
			} else {
				notice.className = 'admin-alert admin-alert--ok'
				notice.textContent = 'İmza anahtarı tanımlı değil; güncelleme paketleri SHA-256 bütünlük doğrulamasıyla imzasız olarak doğrudan yayınlanır. İstersen Cloudflare panelinden UPDATE_SIGNING_KEY ekleyerek imzalamayı açabilirsin.'
			}
		}
		lastRequestIp = data.requestIp || ''
		const ipCode = byId('launcherUpdateClientIp')
		if (ipCode) ipCode.textContent = lastRequestIp || 'bilinmiyor'
		const list = data.updates || []
		byId('launcherUpdateCount').textContent = `${list.length} kayıt`
		rows.replaceChildren()
		if (!list.length) {
			const tr = el('tr')
			const td = el('td', 'admin-empty', 'Henüz güncelleme paketi yüklenmedi.')
			td.colSpan = 8
			tr.appendChild(td)
			rows.appendChild(tr)
			return
		}
		for (const row of list) {
			const unfinished = !row.manifest
			const tr = el('tr')
			const version = el('td')
			version.appendChild(el('strong', '', row.version))
			tr.appendChild(version)
			tr.appendChild(el('td', '', row.filename))
			tr.appendChild(el('td', '', formatBytes(row.sizeBytes)))
			const signed = el('td')
			signed.appendChild(badge(row.signature ? 'İmzalı' : 'İmzasız (doğrudan)', row.signature ? 'ok' : 'muted'))
			tr.appendChild(signed)
			tr.appendChild(el('td', '', row.uploadedBy))
			tr.appendChild(el('td', '', formatDate(row.uploadedAt)))
			const state = el('td')
			state.appendChild(unfinished ? badge('Yarım yükleme', 'warn') : publishBadge(row))
			if (row.targetIp) state.appendChild(badge(`Test: ${row.targetIp}`, 'muted'))
			tr.appendChild(state)
			const actions = el('td')
			if (!row.active) {
				if (!row.publishedAt && !unfinished) {
					const publishBtn = button('Yayınla', 'admin-btn admin-btn--primary admin-btn--tiny', async (event) => {
						await busy(event.currentTarget, async () => {
							try {
								await securePost({ action: 'launcher-update-publish', id: row.id })
								toast(`${row.version} yayınlandı.`)
								await loadLauncherUpdates()
							} catch (error) {
								toast(error.message, true)
							}
						})
					})
					actions.appendChild(publishBtn)
				}
				const delBtn = button('Sil', 'admin-btn admin-btn--ghost admin-btn--tiny', async (event) => {
					if (!window.confirm(`${row.version} paketi silinsin mi?`)) return
					await busy(event.currentTarget, async () => {
						try {
							await securePost({ action: 'launcher-update-delete', id: row.id })
							toast('Paket silindi.')
							await loadLauncherUpdates()
						} catch (error) {
							toast(error.message, true)
						}
					})
				})
				actions.appendChild(delBtn)
			}
			tr.appendChild(actions)
			rows.appendChild(tr)
		}
	}

	byId('launcherUpdateForm')?.addEventListener('submit', async (event) => {
		event.preventDefault()
		const version = byId('launcherUpdateVersion').value.trim()
		const file = byId('launcherUpdateFile').files?.[0]
		const notes = byId('launcherUpdateNotes').value.trim()
		const targetIp = (byId('launcherUpdateTargetIp')?.value || '').trim()
		const publish = byId('launcherUpdatePublish').checked
		if (!version || !file) return toast('Sürüm ve dosya gerekli.', true)
		try {
			await uploadPackage({
				kind: 'launcher',
				file,
				version,
				notes,
				targetIp,
				publish,
				progressId: 'launcherUpdateProgress',
				statusId: 'launcherUpdateStatus',
				submitBtn: byId('launcherUpdateSubmit'),
			})
			byId('launcherUpdateForm').reset()
			byId('launcherUpdatePublish').checked = true
			await loadLauncherUpdates()
		} catch (error) {
			toast(error.message, true)
		}
	})
	byId('launcherUpdateReload')?.addEventListener('click', () => loadLauncherUpdates().catch((e) => toast(e.message, true)))
	byId('launcherUpdateUseMyIp')?.addEventListener('click', () => {
		const input = byId('launcherUpdateTargetIp')
		if (!input) return
		if (!lastRequestIp) return toast('IP adresi alınamadı.', true)
		input.value = lastRequestIp
		toast('Test hedefi olarak bu bilgisayarın IP adresi yazıldı.')
	})

	/* ------------------ Güvenlik ------------------ */

	async function loadSecurity() {
		const data = await api('/api/admin?view=security')
		const mfa = data.mfa || {}
		const status = byId('mfaStatus')
		if (status) {
			status.textContent = mfa.enrolled
				? 'MFA etkin. Kritik işlemlerde yönetici adım şifresi (veya 6 haneli kod) istenir.'
				: 'MFA şu an kapalı. Kritik işlemlerde yönetici adım şifresi istenir; MFA ek koruma sağlar.'
		}
		byId('mfaSetupBtn').hidden = Boolean(mfa.enrolled)
		byId('mfaDisableBtn').hidden = !mfa.enrolled
		if (mfa.enrolled) byId('mfaSetupBox').hidden = true

		const rows = byId('roleRows')
		if (!rows) return
		rows.replaceChildren()
		const admins = data.admins || []
		if (!admins.length) {
			const tr = el('tr')
			const td = el('td', 'admin-empty', 'Veritabanında ek rol kaydı yok; yerleşik yöneticiler (ADMIN_IDS) her zaman yetkilidir.')
			td.colSpan = 5
			tr.appendChild(td)
			rows.appendChild(tr)
			return
		}
		for (const row of admins) {
			const tr = el('tr')
			tr.appendChild(el('td', '', row.global_name || row.username ? `${row.global_name || row.username} (${row.user_id})` : row.user_id))
			tr.appendChild(el('td', '', roleLabel(row.role)))
			const state = el('td')
			state.appendChild(badge(row.active ? 'Aktif' : 'Pasif', row.active ? 'ok' : 'warn'))
			tr.appendChild(state)
			tr.appendChild(el('td', '', formatDate(row.created_at)))
			const actions = el('td')
			if (row.active) {
				const revoke = button('Kaldır', 'admin-btn admin-btn--ghost admin-btn--tiny', async (event) => {
					await busy(event.currentTarget, async () => {
						try {
							await securePost({ action: 'role-revoke', userId: row.user_id, role: row.role })
							toast('Rol kaldırıldı.')
							await loadSecurity()
						} catch (error) {
							toast(error.message, true)
						}
					})
				})
				actions.appendChild(revoke)
			}
			tr.appendChild(actions)
			rows.appendChild(tr)
		}

		// Sahip değilse rol formunu gizle.
		const roleForm = byId('roleForm')
		if (roleForm && !(data.roles || []).includes('owner')) roleForm.hidden = true
	}

	byId('mfaSetupBtn')?.addEventListener('click', async (event) => {
		await busy(event.currentTarget, async () => {
			try {
				const result = await api('/api/admin', {
					method: 'POST',
					body: JSON.stringify({ action: 'mfa-setup' }),
				})
				byId('mfaSetupBox').hidden = false
				byId('mfaSecret').textContent = result.secret
				toast('Gizli anahtarı uygulamana ekle, sonra kodu doğrula.')
			} catch (error) {
				toast(error.message, true)
			}
		})
	})

	byId('mfaEnableBtn')?.addEventListener('click', async (event) => {
		const code = byId('mfaEnableCode').value.trim()
		if (!/^\d{6}$/.test(code)) return toast('6 haneli kodu gir.', true)
		await busy(event.currentTarget, async () => {
			try {
				const result = await api('/api/admin', {
					method: 'POST',
					body: JSON.stringify({ action: 'mfa-enable', code }),
				})
				byId('mfaSetupBox').hidden = true
				byId('mfaEnableCode').value = ''
				const recovery = byId('mfaRecovery')
				recovery.hidden = false
				recovery.textContent = `Kurtarma kodlarını güvenli bir yere kaydet (bir kez gösterilir): ${(result.recoveryCodes || []).join(', ')}`
				toast('MFA etkinleştirildi.')
				await loadSecurity()
			} catch (error) {
				toast(error.message, true)
			}
		})
	})

	byId('mfaDisableBtn')?.addEventListener('click', async (event) => {
		if (!window.confirm("MFA kapatılsın mı? Kritik işlemler artık yeniden kimlik doğrulaması istemeyecek.")) return
		await busy(event.currentTarget, async () => {
			try {
				await securePost({ action: 'mfa-disable' })
				setStepUp(null, 0)
				toast("MFA kapatıldı.")
				await loadSecurity()
			} catch (error) {
				toast(error.message, true)
			}
		})
	})

	byId('roleForm')?.addEventListener('submit', async (event) => {
		event.preventDefault()
		const userId = byId('roleUserId').value.trim()
		const role = byId('roleName').value
		if (!userId) return
		try {
			await securePost({ action: 'role-grant', userId, role })
			toast('Rol verildi.')
			byId('roleUserId').value = ''
			await loadSecurity()
		} catch (error) {
			toast(error.message, true)
		}
	})

	/* ------------------ switchView sarmalayıcı ------------------ */

	const baseSwitchView = window.switchView
	if (typeof baseSwitchView === 'function') {
		window.switchView = async function patchedSwitchView(view, param) {
			if (typeof adminCanView === 'function' && !adminCanView(view)) return
			await baseSwitchView.call(this, view, param)
			try {
				if (view === 'site-updates') await loadSiteUpdates()
				if (view === 'launcher-updates') await loadLauncherUpdates()
				if (view === 'security') await loadSecurity()
			} catch (error) {
				if (error.status === 401) showGate()
				else if (error.status === 403) toast('Bu bölüm için yetkiniz yok.', true)
				else toast(error.message, true)
			}
		}
	}
})()
