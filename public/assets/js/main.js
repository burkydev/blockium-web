'use strict'

const topbar = document.getElementById('topbar')
const burger = document.getElementById('burger')
const nav = document.getElementById('nav')

function onScroll() {
	topbar.classList.toggle('is-scrolled', window.scrollY > 10)
}

onScroll()
window.addEventListener('scroll', onScroll, { passive: true })

if (burger && nav) {
	burger.addEventListener('click', () => {
		const open = burger.getAttribute('aria-expanded') === 'true'
		burger.setAttribute('aria-expanded', String(!open))
		nav.classList.toggle('is-open', !open)
	})

	nav.addEventListener('click', (event) => {
		if (event.target.tagName !== 'A') return
		burger.setAttribute('aria-expanded', 'false')
		nav.classList.remove('is-open')
	})

	window.addEventListener('resize', () => {
		if (window.innerWidth > 760) {
			burger.setAttribute('aria-expanded', 'false')
			nav.classList.remove('is-open')
		}
	})
}

const navLinks = Array.from(document.querySelectorAll('.nav a'))
const tracked = navLinks
	.map((link) => document.querySelector(link.getAttribute('href')))
	.filter(Boolean)

if ('IntersectionObserver' in window && tracked.length) {
	const observer = new IntersectionObserver(
		(entries) => {
			const top = entries
				.filter((entry) => entry.isIntersecting)
				.sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]

			if (!top) return

			navLinks.forEach((link) => {
				link.classList.toggle('is-current', link.getAttribute('href') === `#${top.target.id}`)
			})
		},
		{ rootMargin: '-40% 0px -50% 0px', threshold: [0, 0.25, 0.7] },
	)

	tracked.forEach((section) => observer.observe(section))
}

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const revealItems = document.querySelectorAll('.card, .row, .download, .faq details, .band-head')

if ('IntersectionObserver' in window && !reduceMotion) {
	revealItems.forEach((item) => item.classList.add('reveal'))

	const revealObserver = new IntersectionObserver(
		(entries) => {
			entries.forEach((entry) => {
				if (!entry.isIntersecting) return
				entry.target.classList.add('on')
				revealObserver.unobserve(entry.target)
			})
		},
		{ rootMargin: '0px 0px -8% 0px', threshold: 0.06 },
	)

	revealItems.forEach((item) => revealObserver.observe(item))
}

const tabs = Array.from(document.querySelectorAll('.tab'))
const panels = Array.from(document.querySelectorAll('.panel'))

function selectTab(tab) {
	tabs.forEach((item) => {
		const active = item === tab
		item.classList.toggle('is-on', active)
		item.setAttribute('aria-selected', String(active))
		item.tabIndex = active ? 0 : -1
	})

	panels.forEach((panel) => {
		const active = panel.id === tab.getAttribute('aria-controls')
		panel.hidden = !active
		panel.classList.toggle('is-on', active)
	})
}

tabs.forEach((tab, index) => {
	tab.tabIndex = tab.classList.contains('is-on') ? 0 : -1
	tab.addEventListener('click', () => selectTab(tab))

	tab.addEventListener('keydown', (event) => {
		const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End']
		if (!keys.includes(event.key)) return

		event.preventDefault()
		let next = index

		if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
		if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
		if (event.key === 'Home') next = 0
		if (event.key === 'End') next = tabs.length - 1

		tabs[next].focus()
		selectTab(tabs[next])
	})
})

const lightbox = document.getElementById('lightbox')
const lightboxImg = document.getElementById('lightboxImg')
const lightboxName = document.getElementById('lightboxName')
const lightboxClose = document.getElementById('lightboxClose')
let returnFocus = null

function openLightbox(button) {
	returnFocus = button
	lightboxImg.src = button.dataset.img
	lightboxImg.alt = button.dataset.name || 'Ekran görüntüsü'
	lightboxName.textContent = button.dataset.name || ''
	lightbox.hidden = false
	document.body.style.overflow = 'hidden'
	lightboxClose.focus()
}

function closeLightbox() {
	lightbox.hidden = true
	lightboxImg.removeAttribute('src')
	lightboxImg.alt = ''
	document.body.style.overflow = ''
	if (returnFocus) returnFocus.focus()
}

document.querySelectorAll('.zoom').forEach((button) => {
	button.addEventListener('click', () => openLightbox(button))
})

if (lightbox) {
	lightboxClose.addEventListener('click', closeLightbox)

	lightbox.addEventListener('click', (event) => {
		if (event.target === lightbox) closeLightbox()
	})

	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape' && !lightbox.hidden) closeLightbox()
	})
}

const copyBtn = document.getElementById('copyHash')
function copyFallback(text) {
	const area = document.createElement('textarea')
	area.value = text
	area.setAttribute('readonly', '')
	area.style.position = 'fixed'
	area.style.top = '-1000px'
	document.body.appendChild(area)
	area.select()

	let ok = false
	try {
		ok = document.execCommand('copy')
	} catch {
		ok = false
	}

	document.body.removeChild(area)
	return ok
}

if (copyBtn) {
	copyBtn.addEventListener('click', async () => {
		const hash = copyBtn.dataset.hash || ''
		if (!hash) return

		let ok = false

		if (navigator.clipboard && window.isSecureContext) {
			try {
				await navigator.clipboard.writeText(hash)
				ok = true
			} catch {
				ok = copyFallback(hash)
			}
		} else {
			ok = copyFallback(hash)
		}

		copyBtn.textContent = ok ? 'Kopyalandı' : 'Olmadı'
		copyBtn.classList.toggle('is-done', ok)

		setTimeout(() => {
			copyBtn.textContent = 'Kopyala'
			copyBtn.classList.remove('is-done')
		}, 2000)
	})
}

const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches

if (finePointer && !reduceMotion) {
	document.querySelectorAll('.shot-frame, .zoom').forEach((element) => {
		let raf = 0
		let target = { rx: 0, ry: 0, tx: 0, ty: 0, sc: 1 }
		let current = { rx: 0, ry: 0, tx: 0, ty: 0, sc: 1 }

		const render = () => {
			current.rx += (target.rx - current.rx) * 0.16
			current.ry += (target.ry - current.ry) * 0.16
			current.tx += (target.tx - current.tx) * 0.16
			current.ty += (target.ty - current.ty) * 0.16
			current.sc += (target.sc - current.sc) * 0.16

			element.style.setProperty('--rx', `${current.rx.toFixed(2)}deg`)
			element.style.setProperty('--ry', `${current.ry.toFixed(2)}deg`)
			element.style.setProperty('--tx', `${current.tx.toFixed(2)}px`)
			element.style.setProperty('--ty', `${current.ty.toFixed(2)}px`)
			element.style.setProperty('--sc', current.sc.toFixed(3))

			const settled =
				Math.abs(target.rx - current.rx) < 0.05 &&
				Math.abs(target.ry - current.ry) < 0.05 &&
				Math.abs(target.tx - current.tx) < 0.05 &&
				Math.abs(target.ty - current.ty) < 0.05 &&
				Math.abs(target.sc - current.sc) < 0.0005

			raf = settled && !element.matches(':hover') ? 0 : requestAnimationFrame(render)
		}

		element.addEventListener('pointerenter', () => {
			element.classList.add('is-pressing')
			target.sc = 1.035
			if (!raf) raf = requestAnimationFrame(render)
		})

		element.addEventListener('pointermove', (event) => {
			const rect = element.getBoundingClientRect()
			const x = (event.clientX - rect.left) / rect.width
			const y = (event.clientY - rect.top) / rect.height

			target.ry = (x - 0.5) * 11
			target.rx = (0.5 - y) * 9
			target.tx = (x - 0.5) * -14
			target.ty = (y - 0.5) * -10

			element.style.setProperty('--px', `${(x * 100).toFixed(1)}%`)
			element.style.setProperty('--py', `${(y * 100).toFixed(1)}%`)
		})

		element.addEventListener('pointerleave', () => {
			element.classList.remove('is-pressing')
			target = { rx: 0, ry: 0, tx: 0, ty: 0, sc: 1 }
			if (!raf) raf = requestAnimationFrame(render)
		})

		element.addEventListener('pointerdown', () => {
			target.sc = 0.985
		})

		element.addEventListener('pointerup', () => {
			target.sc = 1.035
		})
	})
}

/* ---------- discord: davet sayıları ---------- */

const discordStats = document.getElementById('discordStats')

if (discordStats) {
	const members = document.getElementById('discordMembers')
	const online = document.getElementById('discordOnline')

	const format = (value) => (typeof value === 'number' ? value.toLocaleString('tr-TR') : '—')

	fetch('/api/discord/invite', { headers: { accept: 'application/json' } })
		.then((response) => (response.ok ? response.json() : null))
		.then((data) => {
			if (!data || !data.configured || typeof data.memberCount !== 'number') return

			members.textContent = format(data.memberCount)
			online.textContent = format(data.onlineCount)
			discordStats.hidden = false
		})
		.catch(() => {
			// Sayılar gelmezse bölüm davet bağlantısıyla çalışmaya devam eder.
		})
}

