'use strict'

/**
 * Storefront: loads the public catalogue from /api/shop, filters by category
 * and search. Free products are claimed straight into the signed-in account
 * via /api/shop/claim; paid products send buyers to the Discord server.
 */
const DISCOUNT_URL = 'https://discord.gg/blockium'

const shopGrid = document.getElementById('shopGrid')
const shopEmpty = document.getElementById('shopEmpty')
const shopCategories = document.getElementById('shopCategories')
const shopSearch = document.getElementById('shopSearch')
const buyModal = document.getElementById('buyModal')
const buyProduct = document.getElementById('buyProduct')
const buyTitle = document.getElementById('buyTitle')
const buyDiscord = document.getElementById('buyDiscord')
const buyDiscordPreview = document.getElementById('buyDiscordPreview')
const buyKicker = document.getElementById('buyKicker')
const buyText = document.getElementById('buyText')
const buyClaimText = document.getElementById('buyClaimText')
const buyClaim = document.getElementById('buyClaim')
const buyLogin = document.getElementById('buyLogin')
const buyStatus = document.getElementById('buyStatus')

let catalogue = { categories: [], products: [], discordUrl: DISCOUNT_URL }
let discordInvite = null
let discordInviteLoading = null
let activeCategory = 'all'
let activeQuery = ''
let signedIn = false
let claimedIds = new Set()
let claimBusy = false
let modalProduct = null

function el(tag, className, text) {
	const node = document.createElement(tag)
	if (className) node.className = className
	if (text !== undefined) node.textContent = text
	return node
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

function effectivePrices(product) {
	const normal = Number(product.price) || 0
	const sale = product.salePrice === null || product.salePrice === undefined ? null : Number(product.salePrice)
	if (sale !== null && Number.isFinite(sale) && sale < normal) {
		return { current: sale, old: normal, discounted: true }
	}
	return { current: normal, old: null, discounted: false }
}

function discountedPercent(prices) {
	if (!prices.discounted || !prices.old) return 0
	return Math.round(((prices.old - prices.current) / prices.old) * 100)
}

function renderCategoryFilters() {
	if (!shopCategories) return
	const items = [{ id: 'all', name: 'Tümü' }, ...catalogue.categories]
	shopCategories.replaceChildren(
		...items.map((category) => {
			const button = el('button', `shop-filter${activeCategory === String(category.id) ? ' is-active' : ''}`, category.name)
			button.type = 'button'
			button.setAttribute('role', 'tab')
			button.setAttribute('aria-selected', activeCategory === String(category.id) ? 'true' : 'false')
			button.addEventListener('click', () => {
				activeCategory = String(category.id)
				renderCategoryFilters()
				renderProducts()
			})
			return button
		}),
	)
}

function filteredProducts() {
	const query = activeQuery.trim().toLocaleLowerCase('tr-TR')
	return catalogue.products.filter((product) => {
		if (activeCategory !== 'all' && String(product.categoryId) !== activeCategory) return false
		if (!query) return true
		const haystack = `${product.name || ''} ${product.description || ''} ${product.categoryName || ''} ${product.badge || ''}`
			.toLocaleLowerCase('tr-TR')
		return haystack.includes(query)
	})
}

function formatCount(value) {
	const number = Number(value)
	if (!Number.isFinite(number) || number < 0) return null
	return number.toLocaleString('tr-TR')
}

function renderDiscordPreview() {
	if (!buyDiscordPreview) return
	const invite = discordInvite
	if (!invite) {
		buyDiscordPreview.hidden = true
		buyDiscordPreview.replaceChildren()
		return
	}

	const icon = el('span', 'shop-discord-preview-icon')
	if (invite.icon && invite.guildId) {
		const image = el('img')
		image.alt = ''
		image.src = `https://cdn.discordapp.com/icons/${invite.guildId}/${invite.icon}.${String(invite.icon).startsWith('a_') ? 'gif' : 'png'}?size=128`
		image.addEventListener('error', () => {
			icon.replaceChildren(document.createTextNode(String(invite.guildName || 'B').slice(0, 1).toUpperCase()))
		})
		icon.appendChild(image)
	} else {
		icon.textContent = String(invite.guildName || 'B').slice(0, 1).toUpperCase()
	}

	const info = el('span', 'shop-discord-preview-info')
	info.appendChild(el('strong', null, invite.guildName || 'Blockium'))
	const parts = []
	const members = formatCount(invite.memberCount)
	const online = formatCount(invite.onlineCount)
	if (members) parts.push(`${members} üye`)
	if (online) parts.push(`${online} çevrimiçi`)
	info.appendChild(el('small', null, parts.length ? parts.join(' · ') : 'Discord sunucumuz'))

	buyDiscordPreview.replaceChildren(icon, info, el('span', 'shop-discord-preview-badge', 'Ön izleme'))
	buyDiscordPreview.hidden = false
}

function loadDiscordPreview() {
	if (discordInvite) return Promise.resolve(discordInvite)
	if (discordInviteLoading) return discordInviteLoading
	discordInviteLoading = fetch('/api/discord/invite', { credentials: 'same-origin' })
		.then((response) => (response.ok ? response.json() : null))
		.then((data) => {
			discordInvite = data && typeof data === 'object' ? data : { guildName: 'Blockium', inviteUrl: DISCOUNT_URL }
			renderDiscordPreview()
			return discordInvite
		})
		.catch(() => {
			discordInvite = { guildName: 'Blockium', inviteUrl: DISCOUNT_URL }
			renderDiscordPreview()
			return discordInvite
		})
		.finally(() => {
			discordInviteLoading = null
		})
	return discordInviteLoading
}

function setModalStatus(message, isError) {
	if (!buyStatus) return
	buyStatus.textContent = message || ''
	buyStatus.hidden = !message
	buyStatus.classList.toggle('is-error', Boolean(message && isError))
	buyStatus.classList.toggle('is-ok', Boolean(message && !isError))
}

function updateClaimControls(product) {
	const claimed = claimedIds.has(Number(product.id))
	if (buyKicker) buyKicker.textContent = 'Ücretsiz ürün'
	if (buyDiscord) buyDiscord.hidden = true
	if (buyDiscordPreview) buyDiscordPreview.hidden = true
	if (buyText) buyText.hidden = true
	if (buyClaimText) {
		buyClaimText.hidden = false
		buyClaimText.textContent = claimed
			? 'Bu ürün zaten hesabına tanımlı.'
			: signedIn
				? 'Bu ürün ücretsiz. Onayladığında doğrudan hesabına tanımlanır.'
				: 'Bu ücretsiz ürünü hesabına eklemek için Blockium hesabına giriş yap.'
	}
	if (buyClaim) {
		buyClaim.hidden = !signedIn || claimed
		buyClaim.disabled = claimBusy
		buyClaim.textContent = claimBusy ? 'Ekleniyor…' : 'Hesabıma ekle'
	}
	if (buyLogin) buyLogin.hidden = signedIn || claimed
}

function openBuyModal(product) {
	if (!buyModal) return
	modalProduct = product
	const prices = effectivePrices(product)
	const free = prices.current <= 0
	buyTitle.textContent = product.name
	buyProduct.replaceChildren()

	const image = el('img')
	image.alt = ''
	image.src = product.imageUrl
	buyProduct.appendChild(image)

	const info = el('div', 'shop-modal-product-info')
	info.appendChild(el('strong', null, product.name))
	const priceText = prices.discounted
		? `${formatTry(prices.old)} → ${formatTry(prices.current)}`
		: formatTry(prices.current)
	info.appendChild(el('span', null, `${product.categoryName || 'Ürün'} · ${priceText}`))
	buyProduct.appendChild(info)

	setModalStatus('')
	if (free) {
		updateClaimControls(product)
	} else {
		if (buyKicker) buyKicker.textContent = 'Satın alma'
		if (buyDiscord) buyDiscord.hidden = false
		if (buyClaim) buyClaim.hidden = true
		if (buyLogin) buyLogin.hidden = true
		if (buyText) buyText.hidden = false
		if (buyClaimText) buyClaimText.hidden = true
		buyDiscord.href = catalogue.discordUrl || DISCOUNT_URL
		renderDiscordPreview()
		void loadDiscordPreview()
	}
	buyModal.hidden = false
	document.body.classList.add('shop-modal-open')
}

function closeBuyModal() {
	if (!buyModal) return
	buyModal.hidden = true
	document.body.classList.remove('shop-modal-open')
}

async function claimModalProduct() {
	if (!modalProduct || claimBusy) return
	const product = modalProduct
	const productId = Number(product.id)
	if (!Number.isInteger(productId) || claimedIds.has(productId)) return
	claimBusy = true
	setModalStatus('')
	if (buyClaim) {
		buyClaim.disabled = true
		buyClaim.textContent = 'Ekleniyor…'
	}
	try {
		const response = await fetch('/api/shop/claim', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'content-type': 'application/json', accept: 'application/json' },
			body: JSON.stringify({ productId }),
		})
		const data = await response.json().catch(() => ({}))
		if (response.status === 401) {
			claimBusy = false
			signedIn = false
			openBuyModal(product)
			setModalStatus('Bu ürünü hesabına eklemek için giriş yapmalısın.', true)
			return
		}
		if (!response.ok) throw new Error(data.error || 'Ürün hesabına eklenemedi.')
		claimBusy = false
		claimedIds.add(productId)
		renderProducts()
		if (modalProduct && Number(modalProduct.id) === productId) openBuyModal(modalProduct)
		setModalStatus(
			data.alreadyClaimed ? 'Bu ürün zaten hesabındaydı.' : 'Ürün hesabına tanımlandı.',
			false,
		)
	} catch (error) {
		claimBusy = false
		if (modalProduct && Number(modalProduct.id) === productId) openBuyModal(modalProduct)
		setModalStatus(error.message || 'Ürün hesabına eklenemedi.', true)
	}
}

function buildCard(product) {
	const card = el('article', 'shop-card')

	const media = el('div', 'shop-card-media')
	const image = el('img')
	image.alt = product.name || ''
	image.loading = 'lazy'
	image.src = product.imageUrl
	media.appendChild(image)
	if (product.categoryName) media.appendChild(el('span', 'shop-card-cat', product.categoryName))
	if (product.badge) media.appendChild(el('span', 'shop-card-badge', product.badge))
	card.appendChild(media)

	const body = el('div', 'shop-card-body')
	body.appendChild(el('h2', null, product.name))
	if (product.description) body.appendChild(el('p', 'shop-card-desc', product.description))

	const foot = el('div', 'shop-card-foot')
	const prices = effectivePrices(product)
	const priceBox = el('div', 'shop-card-price')
	if (prices.discounted) {
		priceBox.appendChild(el('s', null, formatTry(prices.old)))
	}
	const strong = el('strong', null, formatTry(prices.current))
	priceBox.appendChild(strong)
	if (prices.discounted) {
		const percent = discountedPercent(prices)
		priceBox.appendChild(el('span', 'shop-card-discount', percent > 0 ? `%${percent} indirim` : 'İndirimli'))
	}
	foot.appendChild(priceBox)

	const free = prices.current <= 0
	const claimed = free && claimedIds.has(Number(product.id))
	const buy = el(
		'button',
		`shop-buy${claimed ? ' is-claimed' : ''}`,
		claimed ? 'Hesabında' : free ? 'Ücretsiz Al' : 'Al',
	)
	buy.type = 'button'
	if (claimed) {
		buy.disabled = true
		buy.setAttribute('aria-label', `${product.name} zaten hesabında`)
	} else {
		buy.addEventListener('click', () => openBuyModal(product))
	}
	foot.appendChild(buy)

	body.appendChild(foot)
	card.appendChild(body)
	return card
}

function renderProducts() {
	if (!shopGrid) return
	const products = filteredProducts()
	shopGrid.replaceChildren(...products.map(buildCard))
	if (shopEmpty) {
		shopEmpty.hidden = products.length > 0
		shopEmpty.textContent =
			catalogue.products.length === 0
				? 'Mağazada henüz ürün yok. Yakında yeni ürünler eklenecek.'
				: 'Bu filtreye uyan ürün bulunamadı.'
	}
}

async function loadCatalogue() {
	try {
		const response = await fetch('/api/shop', { credentials: 'same-origin' })
		if (!response.ok) throw new Error('Mağaza yüklenemedi.')
		const data = await response.json()
		catalogue = {
			categories: Array.isArray(data.categories) ? data.categories : [],
			products: Array.isArray(data.products) ? data.products : [],
			discordUrl: data.discordUrl || DISCOUNT_URL,
		}
		renderCategoryFilters()
		renderProducts()
	} catch (error) {
		renderCategoryFilters()
		if (shopEmpty) {
			shopEmpty.hidden = false
			shopEmpty.textContent = error.message || 'Mağaza yüklenemedi.'
		}
	}
}

async function loadClaims() {
	try {
		const response = await fetch('/api/shop/claim', { credentials: 'same-origin' })
		if (!response.ok) return
		const data = await response.json().catch(() => null)
		signedIn = Boolean(data?.signedIn)
		const claims = Array.isArray(data?.claims) ? data.claims : []
		claimedIds = new Set(
			claims
				.map((claim) => Number(claim.productId))
				.filter((id) => Number.isInteger(id) && id > 0),
		)
	} catch {
		return
	}
	renderProducts()
}

shopSearch?.addEventListener('input', () => {
	activeQuery = shopSearch.value || ''
	renderProducts()
})

document.getElementById('buyClose')?.addEventListener('click', closeBuyModal)
document.getElementById('buyCancel')?.addEventListener('click', closeBuyModal)
document.getElementById('buyClaim')?.addEventListener('click', () => void claimModalProduct())
document.getElementById('buyBackdrop')?.addEventListener('click', closeBuyModal)
document.addEventListener('keydown', (event) => {
	if (event.key === 'Escape' && buyModal?.hidden === false) closeBuyModal()
})

void loadCatalogue()
void loadClaims()
void loadDiscordPreview()
