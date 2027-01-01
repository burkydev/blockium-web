'use strict'

/**
 * Admin paneli v3 topluluk eklentisi: bildirimler, rozetler, bakım modu,
 * roller & yetkiler ve genel bakış trend grafiği.
 *
 * admin.js'in global yardımcılarını (api, el, badge, button, busy, toast,
 * formatDate, showGate) ve admin-updates.js'in window.adminSecurePost
 * yardımcısını kullanır.
 */
;(() => {
	const byId = (id) => document.getElementById(id)
	const SVG_NS = 'http://www.w3.org/2000/svg'

	function badgeIcon(icon) {
		if (window.BlockiumBadgeIcons?.create) return window.BlockiumBadgeIcons.create(icon)
		const fallback = el('span', 'badge-inline-icon')
		return fallback
	}

	const NOTIFICATION_KINDS = {
		info: ['Bilgi', 'muted'],
		success: ['Başarılı', 'ok'],
		warning: ['Uyarı', 'pending'],
		event: ['Etkinlik', 'vip'],
	}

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

	function securePost(body) {
		if (typeof window.adminSecurePost === 'function') return window.adminSecurePost(body)
		return post(body)
	}

	function setStatus(id, message, isError) {
		const node = byId(id)
		if (!node) return
		node.textContent = message || ''
		node.classList.toggle('is-error', Boolean(isError))
	}

	function emptyRow(colSpan, message) {
		const tr = el('tr')
		const td = el('td', 'admin-empty', message)
		td.colSpan = colSpan
		tr.appendChild(td)
		return tr
	}

	/* ============================ BİLDİRİMLER ============================ */

	async function loadNotifications() {
		const rows = byId('notificationRows')
		if (!rows) return
		const data = await api('/api/admin?view=notifications')
		const list = Array.isArray(data.notifications) ? data.notifications : []
		rows.replaceChildren()
		if (!list.length) {
			rows.appendChild(emptyRow(6, 'Henüz bildirim gönderilmedi.'))
			return
		}
		for (const item of list) {
			const tr = el('tr')
			const title = el('td')
			title.appendChild(el('strong', null, item.title))
			if (item.body) {
				const preview = item.body.length > 90 ? `${item.body.slice(0, 90)}…` : item.body
				title.appendChild(el('small', 'admin-cell-sub', preview))
			}
			tr.appendChild(title)

			const kind = NOTIFICATION_KINDS[item.kind] || NOTIFICATION_KINDS.info
			const kindCell = el('td')
			kindCell.appendChild(badge(kind[0], kind[1]))
			tr.appendChild(kindCell)

			tr.appendChild(el('td', null, item.targetName ? `${item.targetName}` : 'Herkese açık'))
			tr.appendChild(el('td', null, String(Number(item.readCount) || 0)))
			tr.appendChild(el('td', null, formatDate(item.createdAt)))

			const actions = el('td')
			const del = button('Kaldır', 'admin-btn admin-btn--ghost admin-btn--tiny', async (event) => {
				if (!window.confirm(`"${item.title}" bildirimi kaldırılsın mı?`)) return
				await busy(event.currentTarget, async () => {
					try {
						await securePost({ action: 'notification-delete', id: item.id })
						toast('Bildirim kaldırıldı.')
						await loadNotifications()
					} catch (error) {
						toast(error.message, true)
					}
				})
			})
			actions.appendChild(del)
			tr.appendChild(actions)
			rows.appendChild(tr)
		}
	}

	byId('notificationForm')?.addEventListener('submit', async (event) => {
		event.preventDefault()
		const title = byId('notificationTitle')?.value.trim() || ''
		const body = byId('notificationBody')?.value.trim() || ''
		const kind = byId('notificationKind')?.value || 'info'
		const link = byId('notificationLink')?.value.trim() || ''
		const targetUserId = byId('notificationTarget')?.value.trim() || ''
		if (title.length < 3) return setStatus('notificationStatus', 'Başlık en az 3 karakter olmalı.', true)
		if (!body) return setStatus('notificationStatus', 'Bildirim metni gerekli.', true)
		const submit = byId('notificationSubmit')
		if (submit) submit.disabled = true
		setStatus('notificationStatus', '')
		try {
			await securePost({
				action: 'notification-create',
				title,
				body,
				kind,
				link: link || undefined,
				targetUserId: targetUserId || undefined,
			})
			toast('Bildirim yayınlandı.')
			byId('notificationForm').reset()
			setStatus('notificationStatus', targetUserId ? 'Bildirim hedef kullanıcıya gönderildi.' : 'Bildirim herkese açık yayınlandı.')
			await loadNotifications()
		} catch (error) {
			setStatus('notificationStatus', error.message, true)
			toast(error.message, true)
		} finally {
			if (submit) submit.disabled = false
		}
	})
	byId('notificationsReload')?.addEventListener('click', () => {
		loadNotifications().catch((error) => toast(error.message, true))
	})

	/* ============================== ROZETLER ============================== */

	let badgeCatalogCache = []
	let badgeManualIds = []

	async function loadBadges() {
		const catalogNode = byId('badgeCatalog')
		const rows = byId('badgeRows')
		const data = await api('/api/admin?view=badges')
		badgeCatalogCache = Array.isArray(data.catalog) ? data.catalog : []
		badgeManualIds = Array.isArray(data.manualIds) ? data.manualIds : []

		if (catalogNode) {
			catalogNode.replaceChildren()
			for (const item of badgeCatalogCache) {
				const card = el('article', 'badge-lib-card')
				const icon = el('span', 'badge-lib-icon')
				icon.setAttribute('aria-hidden', 'true')
				icon.appendChild(badgeIcon(item.icon))
				card.appendChild(icon)
				const body = el('div', 'badge-lib-body')
				const head = el('div', 'badge-lib-head')
				head.appendChild(el('strong', null, item.name || item.id))
				head.appendChild(badge(item.auto ? 'Otomatik' : 'Elle', item.auto ? 'muted' : 'vip'))
				body.appendChild(head)
				body.appendChild(el('p', null, item.description || ''))
				body.appendChild(
					el('small', 'badge-lib-meta', `${Number(item.count) || 0} kullanıcıda · ${item.id}`),
				)
				card.appendChild(body)
				catalogNode.appendChild(card)
			}
		}

		const select = byId('badgeSelect')
		if (select) {
			const previous = select.value
			select.replaceChildren()
			for (const id of badgeManualIds) {
				const meta = badgeCatalogCache.find((item) => item.id === id)
				const option = document.createElement('option')
				option.value = id
				option.textContent = meta ? meta.name : id
				select.appendChild(option)
			}
			if (previous && badgeManualIds.includes(previous)) select.value = previous
		}

		if (!rows) return
		const grants = Array.isArray(data.grants) ? data.grants : []
		rows.replaceChildren()
		if (!grants.length) {
			rows.appendChild(emptyRow(6, 'Henüz rozet kaydı yok.'))
			return
		}
		for (const grant of grants) {
			const tr = el('tr')
			const userCell = el('td')
			userCell.appendChild(el('strong', null, grant.globalName || grant.username || grant.userId))
			if (grant.username && grant.username !== (grant.globalName || '')) {
				userCell.appendChild(el('small', 'admin-cell-sub', `@${grant.username}`))
			}
			tr.appendChild(userCell)
			tr.appendChild(el('td', null, grant.badgeName || grant.badgeId))

			const sourceCell = el('td')
			sourceCell.appendChild(
				badge(grant.source === 'manual' ? 'Elle verildi' : 'Otomatik', grant.source === 'manual' ? 'vip' : 'muted'),
			)
			tr.appendChild(sourceCell)

			tr.appendChild(el('td', null, grant.grantedBy || '—'))
			tr.appendChild(el('td', null, formatDate(grant.createdAt)))

			const actions = el('td')
			const revoke = button('Kaldır', 'admin-btn admin-btn--ghost admin-btn--tiny', async (event) => {
				if (!window.confirm(`${grant.globalName || grant.username || grant.userId} kullanıcısından "${grant.badgeName}" rozeti kaldırılsın mı?`)) return
				await busy(event.currentTarget, async () => {
					try {
						await securePost({ action: 'badge-revoke', userId: grant.userId, badgeId: grant.badgeId })
						toast('Rozet kaldırıldı.')
						await loadBadges()
					} catch (error) {
						toast(error.message, true)
					}
				})
			})
			actions.appendChild(revoke)
			tr.appendChild(actions)
			rows.appendChild(tr)
		}
	}

	byId('badgeForm')?.addEventListener('submit', async (event) => {
		event.preventDefault()
		const userId = byId('badgeUserId')?.value.trim() || ''
		const badgeId = byId('badgeSelect')?.value || ''
		if (!userId) return setStatus('badgeStatus', 'Kullanıcı gerekli.', true)
		if (!badgeId) return setStatus('badgeStatus', 'Rozet seçilmedi.', true)
		const submit = byId('badgeSubmit')
		if (submit) submit.disabled = true
		setStatus('badgeStatus', '')
		try {
			const result = await securePost({ action: 'badge-grant', userId, badgeId })
			toast(result.already ? 'Kullanıcı bu rozete zaten sahip.' : 'Rozet verildi.')
			setStatus('badgeStatus', result.already ? 'Kullanıcı bu rozete zaten sahip.' : 'Rozet verildi.')
			byId('badgeUserId').value = ''
			await loadBadges()
		} catch (error) {
			setStatus('badgeStatus', error.message, true)
			toast(error.message, true)
		} finally {
			if (submit) submit.disabled = false
		}
	})
	byId('badgesReload')?.addEventListener('click', () => {
		loadBadges().catch((error) => toast(error.message, true))
	})

	/* ============================ BAKIM MODU ============================ */

	let maintenanceState = { enabled: false }

	function renderMaintenanceHistory(history) {
		const rows = byId('maintenanceHistoryRows')
		if (!rows) return
		const list = Array.isArray(history) ? history : []
		rows.replaceChildren()
		if (!list.length) {
			rows.appendChild(emptyRow(4, 'Henüz bakım değişikliği yok.'))
			return
		}
		for (const item of list) {
			const tr = el('tr')
			const stateCell = el('td')
			const isOn = item.target === 'on'
			stateCell.appendChild(badge(isOn ? 'Bakım açık' : 'Bakım kapalı', isOn ? 'pending' : 'ok'))
			tr.appendChild(stateCell)
			tr.appendChild(el('td', null, item.detail || '—'))
			tr.appendChild(el('td', null, item.actorDiscordId || '—'))
			tr.appendChild(el('td', null, formatDate(item.createdAt)))
			rows.appendChild(tr)
		}
	}

	async function loadMaintenance() {
		const data = await api('/api/admin?view=maintenance')
		const state = data.maintenance || {}
		maintenanceState = { enabled: Boolean(state.enabled) }
		const checkbox = byId('maintenanceEnabled')
		if (checkbox) checkbox.checked = Boolean(state.enabled)
		const message = byId('maintenanceMessage')
		if (message) message.value = state.message || ''
		const status = byId('maintenanceStatus')
		if (status) {
			const updated = state.updatedAt ? ` · son değişiklik ${formatDate(state.updatedAt)}` : ''
			status.textContent = state.enabled
				? `Bakım modu şu an AÇIK. Ziyaretçiler bakım sayfasını görüyor${updated}.`
				: `Bakım modu şu an kapalı${updated}.`
			status.classList.toggle('is-error', Boolean(state.enabled))
		}
		renderMaintenanceHistory(data.history)
	}

	byId('maintenanceForm')?.addEventListener('submit', async (event) => {
		event.preventDefault()
		const checkbox = byId('maintenanceEnabled')
		const enabled = Boolean(checkbox?.checked)
		const message = byId('maintenanceMessage')?.value.trim() || ''
		if (enabled && !maintenanceState.enabled) {
			const ok = window.confirm(
				'Bakım modu etkinleştirilsin mi? Ziyaretçiler ve giriş yapmamış kullanıcılar bakım sayfasını görecek; yönetim paneli ve API erişimi açık kalır.',
			)
			if (!ok) {
				if (checkbox) checkbox.checked = maintenanceState.enabled
				return
			}
		}
		const submit = byId('maintenanceSubmit')
		if (submit) submit.disabled = true
		try {
			await securePost({ action: 'maintenance-set', enabled, message })
			toast(enabled ? 'Bakım modu etkinleştirildi.' : 'Bakım modu kapatıldı.')
			await loadMaintenance()
		} catch (error) {
			if (checkbox) checkbox.checked = maintenanceState.enabled
			toast(error.message, true)
		} finally {
			if (submit) submit.disabled = false
		}
	})
	byId('maintenanceReload')?.addEventListener('click', () => {
		loadMaintenance().catch((error) => toast(error.message, true))
	})

	/* ========================= ROLLER & YETKİLER ========================= */

	async function loadRoles() {
		const data = await api('/api/admin?view=roles')
		const ownersNode = byId('rolesOwners')
		if (ownersNode) {
			ownersNode.replaceChildren()
			const owners = Array.isArray(data.owners) ? data.owners : []
			if (!owners.length) {
				ownersNode.appendChild(el('p', 'admin-empty', 'Blockium Geliştiricisi hesap listelenemedi.'))
			} else {
				for (const owner of owners) {
					const card = el('div', 'roles-owner')
					card.appendChild(el('strong', null, owner.globalName || owner.username || owner.id))
					const sub = [owner.username ? `@${owner.username}` : null, owner.id].filter(Boolean).join(' · ')
					card.appendChild(el('small', null, sub))
					card.appendChild(badge('Blockium Geliştiricisi', 'vip'))
					ownersNode.appendChild(card)
				}
			}
			ownersNode.appendChild(
				el(
					'p',
					'admin-hint',
					`Senin rollerin: ${
						Array.isArray(data.actorRoles) && data.actorRoles.length
							? data.actorRoles.map(roleLabel).join(', ')
							: '—'
					}. Rol verme/kaldırma yalnızca Blockium Geliştiricisi hesabında görünür ve adım şifresi ister.`,
				),
			)
		}

		const definitions = byId('roleDefinitionRows')
		if (definitions) {
			definitions.replaceChildren()
			const list = Array.isArray(data.roleDefinitions) ? data.roleDefinitions : []
			if (!list.length) definitions.appendChild(emptyRow(3, 'Rol tanımı yok.'))
			for (const def of list) {
				const tr = el('tr')
				const nameCell = el('td')
				nameCell.appendChild(el('strong', null, def.label || def.id))
				nameCell.appendChild(el('small', 'admin-cell-sub', def.id))
				tr.appendChild(nameCell)
				tr.appendChild(
					el(
						'td',
						null,
						Array.isArray(def.permissions) && def.permissions.includes('*')
							? 'Tüm yetkiler (*)'
							: (def.permissions || []).join(', ') || '—',
					),
				)
				const assignable = el('td')
				assignable.appendChild(
					badge(def.assignable ? 'Atanabilir' : 'Yalnızca sistem', def.assignable ? 'ok' : 'muted'),
				)
				tr.appendChild(assignable)
				definitions.appendChild(tr)
			}
		}

		const rows = byId('roleAdminRows')
		if (!rows) return
		const admins = Array.isArray(data.admins) ? data.admins : []
		rows.replaceChildren()
		if (!admins.length) {
			rows.appendChild(emptyRow(5, 'Veritabanında ek rol kaydı yok; Blockium Geliştiricisi hesaplar her zaman yetkilidir.'))
			return
		}
		for (const row of admins) {
			const tr = el('tr')
			const userCell = el('td')
			userCell.appendChild(el('strong', null, row.global_name || row.username || row.user_id))
			userCell.appendChild(el('small', 'admin-cell-sub', row.user_id))
			tr.appendChild(userCell)
			tr.appendChild(el('td', null, roleLabel(row.role)))
			const stateCell = el('td')
			stateCell.appendChild(badge(row.active ? 'Aktif' : 'Pasif', row.active ? 'ok' : 'pending'))
			tr.appendChild(stateCell)
			tr.appendChild(el('td', null, formatDate(row.created_at)))
			tr.appendChild(el('td', null, row.granted_by || '—'))
			rows.appendChild(tr)
		}
	}

	byId('rolesReload')?.addEventListener('click', () => {
		loadRoles().catch((error) => toast(error.message, true))
	})

	/* ============================ TREND GRAFİĞİ ============================ */

	// Tema duyarlı renkler: tema.css dark modda bu değişkenleri günceller.
	const TREND_SERIES = [
		{ key: 'logins', label: 'Giriş', color: 'var(--ink)' },
		{ key: 'newUsers', label: 'Yeni kullanıcı', color: '#c5a46d' },
		{ key: 'downloads', label: 'İndirme', color: 'var(--text-3)' },
	]

	function formatNumber(value) {
		return new Intl.NumberFormat('tr-TR').format(Number(value) || 0)
	}

	function svgEl(tag, attrs) {
		const node = document.createElementNS(SVG_NS, tag)
		for (const [key, value] of Object.entries(attrs || {})) {
			if (value !== undefined && value !== null) node.setAttribute(key, String(value))
		}
		return node
	}

	function trendLegend() {
		const legend = byId('trendsLegend')
		if (!legend) return
		legend.replaceChildren()
		for (const series of TREND_SERIES) {
			const item = el('span', 'trend-legend-item')
			const dot = el('i')
			dot.style.background = series.color
			item.append(dot, document.createTextNode(series.label))
			legend.appendChild(item)
		}
	}

	function renderTrends(data) {
		const days = Array.isArray(data?.days) ? data.days : []
		const totals = data?.totals || {}
		const totalsNode = byId('trendsTotals')
		if (totalsNode) {
			totalsNode.replaceChildren()
			const cells = [
				['Giriş', totals.logins],
				['Kayıt', totals.registrations],
				['Yeni kullanıcı', totals.newUsers],
				['İndirme', totals.downloads],
				['Zirve aktif kullanıcı', totals.peakActiveUsers],
			]
			for (const [label, value] of cells) {
				const cell = el('div', 'trend-total')
				cell.appendChild(el('span', null, label))
				cell.appendChild(el('strong', null, formatNumber(value)))
				totalsNode.appendChild(cell)
			}
		}

		const chart = byId('trendsChart')
		const empty = byId('trendsEmpty')
		if (!chart) return
		chart.replaceChildren()
		const hasData = days.some((day) => TREND_SERIES.some((series) => Number(day[series.key]) > 0))
		if (!days.length || !hasData) {
			chart.hidden = true
			if (empty) empty.hidden = false
			return
		}
		chart.hidden = false
		if (empty) empty.hidden = true

		const width = 720
		const height = 240
		const pad = { left: 44, right: 16, top: 16, bottom: 34 }
		const innerW = width - pad.left - pad.right
		const innerH = height - pad.top - pad.bottom
		const maxValue = Math.max(
			1,
			...days.flatMap((day) => TREND_SERIES.map((series) => Number(day[series.key]) || 0)),
		)
		// Y eksenini okunaklı bir tamsayıya yuvarla.
		const stepBase = Math.pow(10, Math.max(0, String(Math.ceil(maxValue)).length - 1))
		const niceMax = Math.ceil(maxValue / stepBase) * stepBase
		const yFor = (value) => pad.top + innerH - (Number(value) / niceMax) * innerH
		const xFor = (index) => pad.left + (days.length === 1 ? innerW / 2 : (index / (days.length - 1)) * innerW)

		const svg = svgEl('svg', {
			viewBox: `0 0 ${width} ${height}`,
			preserveAspectRatio: 'none',
			role: 'presentation',
		})

		// Yatay ızgara ve Y etiketleri
		const gridCount = 4
		for (let i = 0; i <= gridCount; i += 1) {
			const value = Math.round((niceMax / gridCount) * i)
			const y = yFor(value)
			svg.appendChild(
				svgEl('line', {
					x1: pad.left,
					x2: width - pad.right,
					y1: y,
					y2: y,
					stroke: 'var(--line, #e2dccf)',
					'stroke-width': 1,
				}),
			)
			const label = svgEl('text', {
				x: pad.left - 8,
				y: y + 4,
				'text-anchor': 'end',
				'font-size': 10,
				fill: 'var(--text-3, #6b7688)',
			})
			label.textContent = formatNumber(value)
			svg.appendChild(label)
		}

		// X etiketleri (her günün kısa etiketi; dar ekranlarda CSS ölçekler)
		days.forEach((day, index) => {
			if (days.length > 10 && index % 2 === 1) return
			const label = svgEl('text', {
				x: xFor(index),
				y: height - 12,
				'text-anchor': 'middle',
				'font-size': 10,
				fill: 'var(--text-3, #6b7688)',
			})
			label.textContent = day.label || String(day.day || '').slice(5)
			svg.appendChild(label)
		})

		for (const series of TREND_SERIES) {
			const points = days.map((day, index) => ({
				x: xFor(index),
				y: yFor(Number(day[series.key]) || 0),
				value: Number(day[series.key]) || 0,
				label: day.label || day.day,
			}))
			const pathData = points
				.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
				.join(' ')
			svg.appendChild(
				svgEl('path', {
					d: pathData,
					fill: 'none',
					stroke: series.color,
					'stroke-width': 2.2,
					'stroke-linejoin': 'round',
					'stroke-linecap': 'round',
				}),
			)
			for (const point of points) {
				const circle = svgEl('circle', {
					cx: point.x.toFixed(1),
					cy: point.y.toFixed(1),
					r: 3,
					fill: 'var(--paper, #fffdf9)',
					stroke: series.color,
					'stroke-width': 2,
				})
				const title = document.createElementNS(SVG_NS, 'title')
				title.textContent = `${point.label} · ${series.label}: ${formatNumber(point.value)}`
				circle.appendChild(title)
				svg.appendChild(circle)
			}
		}

		chart.appendChild(svg)
	}

	async function loadTrends() {
		const data = await api('/api/admin?view=trends')
		renderTrends(data)
	}

	/* ------------------ switchView sarmalayıcı ------------------ */

	trendLegend()

	const baseSwitchView = window.switchView
	if (typeof baseSwitchView === 'function') {
		window.switchView = async function patchedSwitchView(view, param) {
			if (typeof adminCanView === 'function' && !adminCanView(view)) return
			await baseSwitchView.call(this, view, param)
			try {
				if (view === 'overview') await loadTrends()
				if (view === 'notifications') await loadNotifications()
				if (view === 'badges') await loadBadges()
				if (view === 'maintenance') await loadMaintenance()
				if (view === 'roles') await loadRoles()
			} catch (error) {
				if (error.status === 401) {
					if (typeof window.showGate === 'function') window.showGate()
				} else if (error.status === 403) {
					toast('Bu bölüm için yetkiniz yok.', true)
				} else {
					toast(error.message, true)
				}
			}
		}
	}
})()
