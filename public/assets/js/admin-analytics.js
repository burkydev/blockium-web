'use strict'

/**
 * Yönetim paneli analitiği: gerçek verilerle metrik kartları, çizgi/alan,
 * çoklu çizgi ve halka grafikler; günlük/haftalık/aylık/özel aralık; tooltip,
 * legend, loading/empty/error durumları. Harici kütüphane yok (CSP 'self').
 */
;(() => {
	const byId = (id) => document.getElementById(id)
	const SVG_NS = 'http://www.w3.org/2000/svg'
	const nf = new Intl.NumberFormat('tr-TR')

	const COLORS = {
		navy: '#1e293b',
		gold: '#c5a46d',
		slate: '#64748b',
		mist: '#94a3b8',
		track: '#efe7d8',
	}

	const MONTHS_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']

	const ICONS = {
		eye: 'M8 3C4.5 3 1.7 5.1 1 8c.7 2.9 3.5 5 7 5s6.3-2.1 7-5c-.7-2.9-3.5-5-7-5m0 2.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6m0 1.4a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8',
		users: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 15c0-3 2.7-5 6-5s6 2 6 5z',
		download: 'M7 1h2v7l2.5-2.5 1.4 1.4L8 12.8 3.1 6.9l1.4-1.4L7 8zM2 13h12v2H2z',
		refresh: 'M13 8a5 5 0 1 1-1.5-3.6V2h2v5H8.5V5h1.2A3.5 3.5 0 1 0 11.5 8z',
		login: 'M6 1h8v14H6v-2h6V3H6zM7 5l1.4 1.4L7.8 7H1v2h6.8l-.4.6L7 11l-4-3z',
		register: 'M6 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6M0 15c0-3 2.4-5 5.5-5S11 12 11 15zM12 5h2v2h2v2h-2v2h-2V9.5h-2v-2h2z',
		sessions: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1m0 2v5l3 2',
		tokens: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1m0 3h.01M8 7v4',
		star: 'M8 1 10 6l5 .5-4 3.2 1.2 5L8 11.9 3.8 14.7 5 9.7 1 6.5 6 6z',
	}

	const state = {
		range: 'daily',
		from: '',
		to: '',
		data: null,
		loading: false,
		requested: false,
		requestId: 0,
	}

	const tooltip = () => byId('anTooltip')

	/* ------------------------------- yardımcılar ------------------------------- */

	function fmt(value) {
		return nf.format(Number(value) || 0)
	}

	function pct(part, total) {
		if (!total) return '0'
		return fmt(Math.round((part / total) * 1000) / 10)
	}

	function fmtIsoDay(iso) {
		if (!iso) return '—'
		const [y, m, d] = iso.split('-').map(Number)
		if (!y || !m || !d) return iso
		return `${d} ${MONTHS_SHORT[m - 1]} ${y}`
	}

	function svgEl(tag, attrs) {
		const node = document.createElementNS(SVG_NS, tag)
		for (const [key, value] of Object.entries(attrs || {})) {
			if (value !== undefined && value !== null) node.setAttribute(key, String(value))
		}
		return node
	}

	function textEl(tag, className, text) {
		const node = document.createElement(tag)
		if (className) node.className = className
		if (text !== undefined) node.textContent = text
		return node
	}

	/* ------------------------------- tooltip ------------------------------- */

	function hideTooltip() {
		const tip = tooltip()
		if (tip) tip.classList.remove('is-on')
	}

	function showTooltip(title, rows, clientX, clientY) {
		const tip = tooltip()
		if (!tip) return
		const titleNode = document.createElement('strong')
		titleNode.textContent = title
		const nodes = [titleNode]
		for (const [label, value] of rows) {
			const line = document.createElement('span')
			line.textContent = `${label}: ${fmt(value)}`
			nodes.push(line)
		}
		tip.replaceChildren(...nodes)
		tip.classList.add('is-on')
		const width = tip.offsetWidth || 200
		const height = tip.offsetHeight || 60
		let left = clientX + 14
		let top = clientY - height - 12
		if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8
		if (left < 8) left = 8
		if (top < 8) top = clientY + 16
		if (top + height > window.innerHeight - 8) top = window.innerHeight - height - 8
		tip.style.left = `${Math.round(left)}px`
		tip.style.top = `${Math.round(top)}px`
	}

	/* ------------------------------- metrikler ------------------------------- */

	const TRAFFIC_METRICS = [
		{ key: 'pageViews', label: 'Sayfa görüntüleme', color: COLORS.navy, fill: true },
		{ key: 'visitors', label: 'Tekil ziyaretçi', color: COLORS.gold },
	]

	const ACTIVITY_METRICS = [
		{ key: 'downloadsSite', label: 'Site indirme', color: COLORS.navy },
		{ key: 'downloadsLauncher', label: 'Launcher indirme', color: COLORS.gold },
		{ key: 'updateChecks', label: 'Güncelleme kontrolü', color: COLORS.slate },
		{ key: 'logins', label: 'Giriş', color: COLORS.navy, dashed: true },
		{ key: 'registrations', label: 'Kayıt', color: COLORS.gold, dashed: true },
	]

	const UPDATE_LABELS = {
		update: ['Güncelleme sunuldu', COLORS.navy],
		uptodate: ['Güncel', COLORS.gold],
		none: ['Kayıt yok', COLORS.mist],
	}

	const DEVICE_LABELS = {
		desktop: 'Masaüstü',
		mobile: 'Mobil',
		tablet: 'Tablet',
		other: 'Diğer',
		unknown: 'Bilinmiyor',
	}

	const BROWSER_LABELS = {
		chrome: 'Chrome',
		safari: 'Safari',
		edge: 'Edge',
		firefox: 'Firefox',
		opera: 'Opera',
		bot: 'Bot / istemci',
		other: 'Diğer',
		unknown: 'Bilinmiyor',
	}

	/* ------------------------------- kartlar ------------------------------- */

	function deltaInfo(current, previous) {
		const cur = Number(current) || 0
		const prev = Number(previous) || 0
		if (cur === 0 && prev === 0) return { text: 'değişim yok', cls: 'an-delta-flat' }
		if (prev === 0) return { text: `önceki dönem 0 · +${fmt(cur)}`, cls: 'an-delta-up' }
		const change = ((cur - prev) / prev) * 100
		const rounded = Math.round(change * 10) / 10
		if (rounded === 0) return { text: '%0 önceki döneme göre', cls: 'an-delta-flat' }
		const sign = rounded > 0 ? '+' : '−'
		const text = `%${sign}${fmt(Math.abs(rounded))} önceki döneme göre`
		return { text, cls: rounded > 0 ? 'an-delta-up' : 'an-delta-down' }
	}

	function totalCard(icon, label, value, note, noteClass) {
		const card = textEl('div', 'stat')
		const ico = textEl('span', 'stat-ico')
		ico.appendChild(svgIcon(ICONS[icon] || ICONS.eye))
		card.appendChild(ico)
		const body = textEl('div', 'stat-body')
		body.appendChild(textEl('span', null, label))
		body.appendChild(textEl('strong', null, fmt(value)))
		if (note) body.appendChild(textEl('small', noteClass || null, note))
		card.appendChild(body)
		return card
	}

	function renderTotals(data) {
		const grid = byId('anTotals')
		if (!grid) return
		const current = data.totals?.current || {}
		const previous = data.totals?.previous || {}

		const rows = [
			['eye', 'Sayfa Görüntüleme', 'pageViews'],
			['users', 'Tekil Ziyaretçi', 'visitors'],
			['download', 'Site İndirme', 'downloadsSite'],
			['download', 'Launcher İndirme', 'downloadsLauncher'],
			['refresh', 'Güncelleme Kontrolü', 'updateChecks'],
			['star', 'Güncelleme Sunuldu', 'updateOffered'],
			['login', 'Giriş', 'logins'],
			['register', 'Kayıt', 'registrations'],
			['users', 'Yeni Kullanıcı', 'newUsers'],
		]

		const cards = rows.map(([icon, label, key]) => {
			const delta = deltaInfo(current[key], previous[key])
			return totalCard(icon, label, current[key], delta.text, delta.cls)
		})

		cards.push(
			totalCard('users', 'Toplam Kullanıcı', current.usersTotal, 'anlık toplam'),
			totalCard('sessions', 'Aktif Oturum', current.activeSessions, 'anlık'),
			totalCard('tokens', 'Launcher Tokeni', current.activeTokens, 'anlık'),
			totalCard('star', 'Aktif VIP', current.vipActive, 'anlık'),
		)

		grid.replaceChildren(...cards)
	}

	/* ------------------------------- legend ------------------------------- */

	function legendSwatch(metric) {
		const swatch = document.createElement('i')
		swatch.className = 'an-legend-swatch'
		if (metric.dashed) {
			swatch.style.background = 'transparent'
			swatch.style.height = '0'
			swatch.style.borderRadius = '0'
			swatch.style.borderTop = `2px dashed ${metric.color}`
		} else {
			swatch.style.background = metric.color
		}
		return swatch
	}

	function renderLegend(containerId, metrics) {
		const box = byId(containerId)
		if (!box) return
		box.replaceChildren(
			...metrics.map((metric) => {
				const item = textEl('span', 'an-legend-item')
				item.appendChild(legendSwatch(metric))
				item.appendChild(textEl('span', null, metric.label))
				return item
			}),
		)
	}

	/* ------------------------------- çizgi grafik ------------------------------- */

	const CHART = { w: 640, h: 240, pl: 46, pr: 18, pt: 16, pb: 32 }

	function niceScale(values) {
		const max = Math.max(1, ...values.map((v) => Number(v) || 0))
		const exp = 10 ** Math.floor(Math.log10(max))
		const f = max / exp
		const niceF = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10
		const raw = niceF * exp
		const step = Math.max(1, Math.ceil(raw / 4))
		return { max: step * 4, step }
	}

	function renderLineChart({ containerId, emptyId, series, metrics, chartName }) {
		const container = byId(containerId)
		const empty = byId(emptyId)
		if (!container) return

		const points = Array.isArray(series) ? series : []
		const hasData = points.some((point) => metrics.some((metric) => (Number(point[metric.key]) || 0) > 0))
		if (!points.length || !hasData) {
			container.replaceChildren()
			if (empty) empty.hidden = false
			return
		}
		if (empty) empty.hidden = true

		const { w, h, pl, pr, pt, pb } = CHART
		const innerW = w - pl - pr
		const innerH = h - pt - pb
		const scale = niceScale(points.flatMap((point) => metrics.map((metric) => Number(point[metric.key]) || 0)))
		const count = points.length
		const xAt = (i) => (count === 1 ? pl + innerW / 2 : pl + (i * innerW) / (count - 1))
		const yAt = (v) => pt + innerH - (Math.min(v, scale.max) / scale.max) * innerH

		const svg = svgEl('svg', {
			viewBox: `0 0 ${w} ${h}`,
			role: 'presentation',
			preserveAspectRatio: 'xMidYMid meet',
			'aria-hidden': 'true',
			focusable: 'false',
		})

		// Izgara çizgileri ve Y ekseni
		for (let g = 0; g <= 4; g += 1) {
			const value = scale.step * g
			const y = yAt(value)
			svg.appendChild(svgEl('line', { x1: pl, x2: w - pr, y1: y, y2: y, class: 'an-grid-line' }))
			const label = svgEl('text', { x: pl - 8, y: y + 3.5, 'text-anchor': 'end', class: 'an-axis-text' })
			label.textContent = fmt(value)
			svg.appendChild(label)
		}

		// X ekseni etiketleri (en fazla ~6 etiket)
		const labelStep = Math.max(1, Math.ceil((count - 1) / 5))
		for (let i = 0; i < count; i += 1) {
			const last = i === count - 1
			if (i % labelStep !== 0 && !last) continue
			if (last && i % labelStep === 0 && count > 1) continue
			const anchor = i === 0 && count > 1 ? 'start' : last && count > 1 ? 'end' : 'middle'
			const label = svgEl('text', {
				x: xAt(i),
				y: h - 10,
				'text-anchor': anchor,
				class: 'an-axis-text',
			})
			label.textContent = points[i].label
			svg.appendChild(label)
		}

		// Alan dolgusu (yalnızca ilk metrik)
		const fillMetric = metrics.find((metric) => metric.fill)
		if (fillMetric) {
			const baseY = pt + innerH
			const coords = points.map((point, i) => `${xAt(i).toFixed(2)} ${yAt(Number(point[fillMetric.key]) || 0).toFixed(2)}`)
			const area = svgEl('path', {
				d: `M ${coords.join(' L ')} L ${xAt(count - 1).toFixed(2)} ${baseY} L ${xAt(0).toFixed(2)} ${baseY} Z`,
				class: 'an-area',
				fill: fillMetric.color,
				'fill-opacity': '0.1',
			})
			svg.appendChild(area)
		}

		// Çizgiler
		for (const metric of metrics) {
			const coords = points.map((point, i) => [xAt(i), yAt(Number(point[metric.key]) || 0)])
			const d = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`).join(' ')
			let length = 0
			for (let i = 1; i < coords.length; i += 1) {
				length += Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1])
			}
			const path = svgEl('path', {
				d,
				class: 'an-line',
				stroke: metric.color,
				'data-metric': metric.key,
			})
			if (metric.dashed) path.setAttribute('stroke-dasharray', '6 5')
			else path.style.setProperty('--len', Math.max(1, Math.round(length)))
			if (metric.dashed) path.style.animation = 'none'
			svg.appendChild(path)
		}

		// Noktalar (klavye erişilebilir)
		const radius = count > 40 ? 2.2 : 3.4
		for (let i = 0; i < count; i += 1) {
			for (const metric of metrics) {
				const value = Number(points[i][metric.key]) || 0
				const circle = svgEl('circle', {
					cx: xAt(i).toFixed(2),
					cy: yAt(value).toFixed(2),
					r: radius,
					fill: metric.color,
					class: 'an-pt',
					'data-chart': chartName,
					'data-index': i,
					'data-metric': metric.key,
					tabindex: metric === metrics[0] ? '0' : '-1',
				})
				svg.appendChild(circle)
			}
		}

		container.replaceChildren(svg)

		const seriesAt = (index) => {
			const point = points[index]
			if (!point) return
			showTooltip(
				point.fullLabel || point.label,
				metrics.map((metric) => [metric.label, Number(point[metric.key]) || 0]),
				lastPointer.x,
				lastPointer.y,
			)
		}

		const lastPointer = { x: 0, y: 0 }

		container.onmousemove = (event) => {
			lastPointer.x = event.clientX
			lastPointer.y = event.clientY
			const rect = svg.getBoundingClientRect()
			if (!rect.width) return
			const svgX = ((event.clientX - rect.left) / rect.width) * w
			let index = count === 1 ? 0 : Math.round(((svgX - pl) / innerW) * (count - 1))
			index = Math.max(0, Math.min(count - 1, index))
			seriesAt(index)
		}
		container.onmouseleave = hideTooltip

		container.onfocusin = (event) => {
			const target = event.target
			if (!(target instanceof SVGElement) || !target.classList.contains('an-pt')) return
			const index = Number(target.dataset.index)
			const rect = target.getBoundingClientRect()
			lastPointer.x = rect.left + rect.width / 2
			lastPointer.y = rect.top
			seriesAt(index)
		}
		container.onfocusout = hideTooltip
	}

	/* ------------------------------- halka grafik ------------------------------- */

	function renderUpdatesDonut(data) {
		const donut = byId('anUpdatesDonut')
		const keys = byId('anUpdatesKeys')
		const empty = byId('anUpdatesEmpty')
		const wrap = donut?.parentElement
		if (!donut || !keys) return

		const rows = (data.distributions?.updateResults || []).filter((row) => row.count > 0)
		const total = rows.reduce((sum, row) => sum + row.count, 0)

		if (!total) {
			donut.replaceChildren()
			keys.replaceChildren()
			if (wrap) wrap.hidden = true
			if (empty) empty.hidden = false
			return
		}
		if (wrap) wrap.hidden = false
		if (empty) empty.hidden = true

		const r = 70
		const c = 2 * Math.PI * r
		const svg = svgEl('svg', { viewBox: '0 0 180 180', 'aria-hidden': 'true', focusable: 'false' })
		svg.appendChild(svgEl('circle', { cx: 90, cy: 90, r, fill: 'none', stroke: COLORS.track, 'stroke-width': 20 }))

		let offset = 0
		for (const row of rows) {
			const [label, color] = UPDATE_LABELS[row.key] || [row.key || 'Diğer', COLORS.mist]
			const fraction = row.count / total
			const segLen = Math.max(0, fraction * c - (rows.length > 1 ? 1.5 : 0))
			const seg = svgEl('circle', {
				cx: 90,
				cy: 90,
				r,
				fill: 'none',
				stroke: color,
				'stroke-width': 20,
				'stroke-dasharray': `${segLen.toFixed(2)} ${(c - segLen).toFixed(2)}`,
				'stroke-dashoffset': (-offset).toFixed(2),
				transform: 'rotate(-90 90 90)',
				'data-chart': 'updates',
				'data-key': row.key,
			})
			const title = svgEl('title')
			title.textContent = `${label}: ${fmt(row.count)} (%${pct(row.count, total)})`
			seg.appendChild(title)
			svg.appendChild(seg)
			offset += fraction * c
		}

		const center = textEl('div', 'an-donut-total')
		center.appendChild(textEl('strong', null, fmt(total)))
		center.appendChild(textEl('span', null, 'kontrol'))
		donut.replaceChildren(svg, center)

		keys.replaceChildren(
			...rows.map((row) => {
				const [label, color] = UPDATE_LABELS[row.key] || [row.key || 'Diğer', COLORS.mist]
				const item = textEl('div', 'an-key')
				const dot = document.createElement('i')
				dot.style.background = color
				item.appendChild(dot)
				item.appendChild(textEl('span', null, label))
				item.appendChild(textEl('strong', null, fmt(row.count)))
				item.appendChild(textEl('small', null, `%${pct(row.count, total)}`))
				return item
			}),
		)

		const onMove = (event) => {
			const target = event.target
			if (!(target instanceof SVGElement)) return
			const key = target.getAttribute('data-key')
			if (!key) return
			const row = rows.find((item) => item.key === key)
			if (!row) return
			const [label] = UPDATE_LABELS[row.key] || [row.key, COLORS.mist]
			showTooltip(label, [['Kontrol', row.count], ['Pay (%)', Math.round((row.count / total) * 1000) / 10]], event.clientX, event.clientY)
		}
		donut.onmousemove = onMove
		donut.onmouseleave = hideTooltip
	}

	/* ------------------------------- yatay barlar ------------------------------- */

	function renderBars(containerId, emptyId, rows, labels) {
		const box = byId(containerId)
		const empty = byId(emptyId)
		if (!box) return
		const list = (rows || []).filter((row) => row.count > 0)
		const total = list.reduce((sum, row) => sum + row.count, 0)

		if (!total) {
			box.replaceChildren()
			if (empty) empty.hidden = false
			return
		}
		if (empty) empty.hidden = true

		box.replaceChildren(
			...list.map((row) => {
				const share = (row.count / total) * 100
				const wrap = textEl('div', 'an-bar-row')
				const head = textEl('div', 'an-bar-row-head')
				head.appendChild(textEl('span', null, labels[row.key] || row.key || 'Diğer'))
				head.appendChild(textEl('strong', null, `${fmt(row.count)} · %${pct(row.count, total)}`))
				wrap.appendChild(head)
				const track = textEl('div', 'an-bar-track')
				const fill = document.createElement('i')
				fill.style.width = `${Math.max(2, Math.min(100, share))}%`
				track.appendChild(fill)
				wrap.appendChild(track)
				return wrap
			}),
		)
	}

	/* ------------------------------- tablolar ------------------------------- */

	function renderPaths(data) {
		const tbody = byId('anPaths')
		if (!tbody) return
		const rows = data.distributions?.topPaths || []
		const total = rows.reduce((sum, row) => sum + row.count, 0)
		if (!rows.length) {
			tbody.replaceChildren(emptyRow(3, 'Bu aralıkta sayfa görüntülemesi yok.'))
			return
		}
		tbody.replaceChildren(
			...rows.map((row) => {
				const tr = document.createElement('tr')
				const pathCell = document.createElement('td')
				pathCell.appendChild(textEl('code', 'admin-code', row.key || '/'))
				tr.appendChild(pathCell)
				tr.appendChild(textEl('td', null, fmt(row.count)))
				tr.appendChild(textEl('td', null, `%${pct(row.count, total)}`))
				return tr
			}),
		)
	}

	function renderDownloads(data) {
		const tbody = byId('anDownloads')
		if (!tbody) return
		const rows = data.distributions?.topDownloads || []
		if (!rows.length) {
			tbody.replaceChildren(emptyRow(3, 'Bu aralıkta indirme kaydı yok.'))
			return
		}
		const kindLabel = (kind) => (kind === 'site' ? 'Site' : kind === 'launcher' ? 'Launcher' : kind || '—')
		tbody.replaceChildren(
			...rows.map((row) => {
				const tr = document.createElement('tr')
				tr.appendChild(textEl('td', null, kindLabel(row.kind)))
				tr.appendChild(textEl('td', null, row.version || '—'))
				tr.appendChild(textEl('td', null, fmt(row.count)))
				return tr
			}),
		)
	}

	function renderUnmeasurable(data) {
		const box = byId('anUnmeasurable')
		if (!box) return
		const items = data.unmeasurable || []
		box.replaceChildren(
			...items.map((item) => {
				const card = textEl('div', 'an-unmeasurable-item')
				card.appendChild(textEl('strong', null, item.label))
				card.appendChild(textEl('span', 'an-na', 'Ölçülemiyor'))
				card.appendChild(textEl('p', null, item.reason))
				return card
			}),
		)
	}

	/* ------------------------------- aralık notu ------------------------------- */

	function rangeNote(data) {
		const range = data.range || {}
		const span = `${fmtIsoDay(range.from)} – ${fmtIsoDay(range.to)}`
		const bucketText = { day: 'günlük kova', week: 'haftalık kova', month: 'aylık kova' }[range.bucket] || ''
		const kindText =
			range.kind === 'daily'
				? 'Son 30 gün'
				: range.kind === 'weekly'
					? 'Son 12 hafta'
					: range.kind === 'monthly'
						? 'Son 12 ay'
						: 'Özel aralık'
		const previous = range.previous ? ` · önceki dönem ${fmtIsoDay(range.previous.from)} – ${fmtIsoDay(range.previous.to)}` : ''
		return `${kindText}: ${span} (${bucketText}, ${fmt(range.days)} gün)${previous} · saat dilimi UTC`
	}

	function renderMeta(data) {
		const meta = data.meta || {}
		if (byId('anRangeNote')) byId('anRangeNote').textContent = rangeNote(data)
		if (byId('anUpdated')) byId('anUpdated').textContent = meta.generatedAt ? `Veri zamanı: ${formatDate(meta.generatedAt)}` : ''

		const note = byId('anNote')
		if (note) {
			note.textContent = meta.note || ''
			note.className = meta.migrated === false ? 'admin-alert admin-alert--error' : 'admin-hint'
			note.hidden = !meta.note
		}
	}

	/* ------------------------------- render / yükle ------------------------------- */

	function setError(message) {
		const box = byId('anError')
		if (!box) return
		box.textContent = message || ''
		box.hidden = !message
	}

	function setLoading(loading) {
		state.loading = loading
		const loadingEl = byId('anLoading')
		if (loadingEl) loadingEl.hidden = !loading
		const rangeBox = byId('anRange')
		if (rangeBox) rangeBox.style.opacity = loading ? '0.65' : ''
	}

	function render(data) {
		state.data = data
		renderMeta(data)
		renderTotals(data)

		renderLegend('anTrafficLegend', TRAFFIC_METRICS)
		renderLineChart({
			containerId: 'anTraffic',
			emptyId: 'anTrafficEmpty',
			series: data.series || [],
			metrics: TRAFFIC_METRICS,
			chartName: 'traffic',
		})

		renderLegend('anActivityLegend', ACTIVITY_METRICS)
		renderLineChart({
			containerId: 'anActivity',
			emptyId: 'anActivityEmpty',
			series: data.series || [],
			metrics: ACTIVITY_METRICS,
			chartName: 'activity',
		})

		renderUpdatesDonut(data)
		renderBars('anDevices', 'anDevicesEmpty', data.distributions?.devices, DEVICE_LABELS)
		renderBars('anBrowsers', 'anBrowsersEmpty', data.distributions?.browsers, BROWSER_LABELS)
		renderPaths(data)
		renderDownloads(data)
		renderUnmeasurable(data)
	}

	function clearView() {
		state.data = null
		for (const id of ['anTotals', 'anTrafficLegend', 'anActivityLegend']) {
			const node = byId(id)
			if (node) node.replaceChildren()
		}
		for (const id of ['anTraffic', 'anActivity', 'anUpdatesDonut', 'anUpdatesKeys', 'anDevices', 'anBrowsers']) {
			const node = byId(id)
			if (node) node.replaceChildren()
		}
		for (const id of ['anPaths', 'anDownloads']) {
			const node = byId(id)
			if (node) node.replaceChildren()
		}
		hideTooltip()
	}

	async function loadAnalytics() {
		const requestId = state.requestId + 1
		state.requestId = requestId
		state.requested = true
		setError('')
		setLoading(true)

		let url = `/api/admin?view=analytics&range=${encodeURIComponent(state.range)}`
		if (state.range === 'custom') {
			url += `&from=${encodeURIComponent(state.from)}&to=${encodeURIComponent(state.to)}`
		}

		try {
			const data = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' } }).then(async (response) => {
				const payload = await response.json().catch(() => ({}))
				if (!response.ok) {
					const error = new Error(payload.error || 'Analitik verisi alınamadı.')
					error.status = response.status
					throw error
				}
				return payload
			})
			if (requestId !== state.requestId) return
			render(data)
		} catch (error) {
			if (requestId !== state.requestId) return
			if (error.status === 401) {
				if (typeof showGate === 'function') showGate()
				return
			}
			if (error.status === 403) {
				clearView()
				setError('Bu bölüm için yetkiniz yok.')
				return
			}
			clearView()
			setError(error.message || 'Analitik verisi alınamadı.')
		} finally {
			if (requestId === state.requestId) setLoading(false)
		}
	}

	/* ------------------------------- aralık seçici ------------------------------- */

	function isoToday() {
		return new Date().toISOString().slice(0, 10)
	}

	function isoDaysAgo(days) {
		return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
	}

	function syncRangeButtons() {
		for (const btn of document.querySelectorAll('#anRange .an-range-btn')) {
			const active = btn.dataset.range === state.range
			btn.classList.toggle('is-current', active)
			btn.setAttribute('aria-pressed', active ? 'true' : 'false')
		}
		const form = byId('anCustomForm')
		if (form) form.hidden = state.range !== 'custom'
	}

	function initRange() {
		const rangeBox = byId('anRange')
		const form = byId('anCustomForm')
		const fromInput = byId('anFrom')
		const toInput = byId('anTo')

		if (fromInput && toInput) {
			const today = isoToday()
			toInput.value = state.to || state.data?.range?.to || today
			fromInput.value = state.from || state.data?.range?.from || isoDaysAgo(29)
			toInput.max = today
			fromInput.max = today
		}

		rangeBox?.addEventListener('click', (event) => {
			const btn = event.target instanceof Element ? event.target.closest('.an-range-btn') : null
			if (!btn || !btn.dataset.range) return
			const next = btn.dataset.range
			if (!['daily', 'weekly', 'monthly', 'custom'].includes(next)) return
			if (next === 'custom') {
				if (fromInput && toInput) {
					if (!fromInput.value || !toInput.value) {
						toInput.value = state.data?.range?.to || isoToday()
						fromInput.value = state.data?.range?.from || isoDaysAgo(29)
					}
					state.from = fromInput.value
					state.to = toInput.value
				}
			}
			state.range = next
			syncRangeButtons()
			loadAnalytics()
		})

		form?.addEventListener('submit', (event) => {
			event.preventDefault()
			const from = fromInput?.value || ''
			const to = toInput?.value || ''
			if (!from || !to) {
				setError('Başlangıç ve bitiş tarihi seçilmeli.')
				return
			}
			if (from > to) {
				setError('Başlangıç tarihi bitiş tarihinden sonra olamaz.')
				return
			}
			const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1
			if (days > 366) {
				setError('Özel aralık en fazla 366 gün olabilir.')
				return
			}
			state.from = from
			state.to = to
			setError('')
			loadAnalytics()
		})

		syncRangeButtons()
	}

	/* ------------------------------- sarmalayıcı / başlatma ------------------------------- */

	function init() {
		if (!byId('view-analytics')) return
		initRange()

		const baseSwitchView = window.switchView
		if (typeof baseSwitchView === 'function') {
			window.switchView = async function analyticsSwitchView(view, param) {
				if (typeof adminCanView === 'function' && !adminCanView(view)) return
				await baseSwitchView.call(this, view, param)
				if (view === 'analytics') await loadAnalytics()
			}
		}

		window.addEventListener('hashchange', () => {
			if (typeof parseHash !== 'function') return
			const parsed = parseHash()
			const next = typeof titles === 'object' && titles[parsed.view] ? parsed.view : 'overview'
			if (typeof window.switchView === 'function' && next !== currentView) {
				window.switchView(next, parsed.id)
			}
		})

		// İlk yükleme sarmalayıcıdan önce yapıldıysa (nadir) analitik görünümünü tamamla.
		setTimeout(() => {
			const section = byId('view-analytics')
			if (!section || section.hidden || state.requested) return
			if (typeof currentView !== 'undefined' && currentView === 'analytics') loadAnalytics()
		}, 1200)
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init, { once: true })
	} else {
		init()
	}
})()
