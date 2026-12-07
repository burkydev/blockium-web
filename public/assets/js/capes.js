/**
 * Pelerin dokusunu görünüm alanına oturtan ortak hesap.
 *
 * Doku herhangi bir PNG olabilir: 64x32 Minecraft dokusu, 16x16 amblem, hatta
 * fotoğraf. Kırpma bölgesi doku pikseliyle saklanır { x, y, w, h } ve görünüm
 * alanına "contain" mantığıyla çizilir:
 *
 *  - görsel asla esnetilmez, kenarları kesilmez,
 *  - bölge çerçeveyle aynı orandaysa alanı tamamen doldurur (varsayılan),
 *  - bölge farklı orandaysa çerçeve içinde ortalanır (ör. kare amblem),
 *  - yakınlaştırma bölgeyi küçültüp görüntüyü gerçekten büyütür,
 *  - sürükleme ve 1 piksel ince ayar doku pikseline denk gelir.
 *
 * Bu dosya tek kaynaktır: admin paneli, hesap sayfası ve site galerisi aynı
 * hesabı kullanır. Launcher'daki CapeButton aynı formülün TypeScript karşılığıdır.
 *
 * Hesaplar "çerçeve birimi" ile yapılır: çerçeve genişliği 1, yüksekliği 1.6.
 */
;(function () {
	const FRAME_ASPECT = 10 / 16 // genişlik / yükseklik
	const FRAME_HEIGHT = 1 / FRAME_ASPECT // 1.6: çerçeve yüksekliği / genişliği

	function num(value, fallback) {
		const parsed = Number(value)
		return Number.isFinite(parsed) ? parsed : fallback
	}

	/** Doku boyutunu okur; eksikse eski 64x32 varsayımına döner. */
	function textureSize(cape) {
		return {
			width: Math.max(1, num(cape && cape.width, 64)),
			height: Math.max(1, num(cape && cape.height, 32)),
		}
	}

	/** Kırpmayı doku sınırları içine alır. Oranı serbest bırakır. */
	function clampCrop(crop, width, height) {
		const w = Math.min(Math.max(1, num(crop && crop.w, width)), width)
		const h = Math.min(Math.max(1, num(crop && crop.h, height)), height)
		return {
			x: Math.min(Math.max(0, num(crop && crop.x, 0)), width - w),
			y: Math.min(Math.max(0, num(crop && crop.y, 0)), height - h),
			w,
			h,
		}
	}

	/** Dokunun tamamı. */
	function fullCrop(width, height) {
		return clampCrop({ x: 0, y: 0, w: width, h: height }, width, height)
	}

	/** Verilen genişlikte, noktaya ortalanmış bölge. */
	function cropAt(width, height, cropWidth, centerX, centerY) {
		const w = Math.min(Math.max(1, cropWidth), width)
		const h = Math.min(height, w * FRAME_HEIGHT)
		return clampCrop({ x: centerX - w / 2, y: centerY - h / 2, w, h }, width, height)
	}

	/** Minecraft düzenindeki 64x32 dokuların görünen arka yüzü. */
	function minecraftCrop() {
		return { x: 1, y: 1, w: 10, h: 16 }
	}

	/** Dokuya sığan, ortalanmış en büyük 10:16 bölge: çerçeveyi doldurur. */
	function frameCrop(width, height) {
		const w = Math.min(width, height / FRAME_HEIGHT)
		const h = Math.min(height, w * FRAME_HEIGHT)
		return cropAt(width, height, w, width / 2, height / 2)
	}

	/**
	 * Başlangıç kırpması: klasik 64x32 dokuda vanilla arka yüz, diğer her
	 * şeyde çerçeveyi dolduran ortalı bölge.
	 */
	function defaultCrop(width, height) {
		if (width === 64 && height === 32) return clampCrop(minecraftCrop(), width, height)
		return frameCrop(width, height)
	}

	/** Kırpmayı çerçeveye oturtan ölçek (çerçeve birimi / doku pikseli). */
	function fit(crop) {
		return Math.min(1 / crop.w, FRAME_HEIGHT / crop.h)
	}

	/**
	 * Görünüm alanına uygulanacak yüzde değerleri.
	 * Kapsayıcı 10:16 oranında ve `position: relative` olmalı.
	 */
	function styles(cape) {
		const { width, height } = textureSize(cape)
		const crop = clampCrop(cape && cape.crop, width, height)
		const scale = fit(crop)

		const drawnWidth = width * scale
		const drawnHeight = height * scale
		const offsetX = (1 - crop.w * scale) / 2 - crop.x * scale
		const offsetY = (FRAME_HEIGHT - crop.h * scale) / 2 - crop.y * scale

		return {
			width: `${drawnWidth * 100}%`,
			height: `${(drawnHeight / FRAME_HEIGHT) * 100}%`,
			left: `${offsetX * 100}%`,
			top: `${(offsetY / FRAME_HEIGHT) * 100}%`,
			scale,
			crop,
		}
	}

	/** Bir <img> öğesine kırpmayı uygular. */
	function applyToImage(image, cape) {
		if (!image) return null
		const result = styles(cape)
		image.style.position = 'absolute'
		image.style.maxWidth = 'none'
		image.style.maxHeight = 'none'
		image.style.width = result.width
		image.style.height = result.height
		image.style.left = result.left
		image.style.top = result.top
		image.style.imageRendering = 'pixelated'
		image.style.transform = 'none'
		image.style.scale = '1'
		image.style.objectFit = 'fill'
		return result
	}

	/** Sürükleme sırasında kırpmayı kaydırır. */
	function panCrop(cape, delta, box) {
		const { width, height } = textureSize(cape)
		const crop = clampCrop(cape && cape.crop, width, height)
		const scale = fit(crop)
		const frameWidth = Math.max(1, (box && box.width) || 1)
		const perPixel = 1 / (scale * frameWidth)
		return clampCrop(
			{
				x: crop.x - delta.x * perPixel,
				y: crop.y - delta.y * perPixel,
				w: crop.w,
				h: crop.h,
			},
			width,
			height,
		)
	}

	/** factor > 1 yakınlaştırır; kırpmanın merkezi korunur. */
	function zoomCrop(cape, factor) {
		const { width, height } = textureSize(cape)
		const crop = clampCrop(cape && cape.crop, width, height)
		const safe = Math.max(0.05, num(factor, 1))
		return cropAt(width, height, crop.w / safe, crop.x + crop.w / 2, crop.y + crop.h / 2)
	}

	/** Kırpmayı doku pikseli cinsinden kaydırır (ince ayar). */
	function nudgeCrop(cape, dx, dy) {
		const { width, height } = textureSize(cape)
		const crop = clampCrop(cape && cape.crop, width, height)
		return clampCrop({ x: crop.x + dx, y: crop.y + dy, w: crop.w, h: crop.h }, width, height)
	}

	/** Kaydırıcı için: başlangıç bölgesine göre kaç kat yakınlaştırıldı. */
	function zoomLevel(cape) {
		const { width, height } = textureSize(cape)
		const crop = clampCrop(cape && cape.crop, width, height)
		return Math.max(1, defaultCrop(width, height).w / crop.w)
	}

	/** Yakınlaştırmayı ayarlar; kırpmanın merkezi korunur. */
	function setZoom(cape, level) {
		return zoomCrop(cape, Math.max(1, num(level, 1)) / zoomLevel(cape))
	}

	/** Kaydırıcının üst sınırı: 1 doku pikseli genişliğinde bölge. */
	function maxZoom(cape) {
		const { width, height } = textureSize(cape)
		return Math.max(1, defaultCrop(width, height).w)
	}

	window.BlockiumCapes = {
		FRAME_ASPECT,
		FRAME_HEIGHT,
		textureSize,
		clampCrop,
		fullCrop,
		cropAt,
		minecraftCrop,
		frameCrop,
		defaultCrop,
		fit,
		styles,
		applyToImage,
		panCrop,
		zoomCrop,
		nudgeCrop,
		zoomLevel,
		setZoom,
		maxZoom,
	}
})()
