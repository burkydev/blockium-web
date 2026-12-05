'use strict'

/**
 * Sign-in landing page. The launcher normally opens the login endpoint
 * directly, but this page is the stable entry point we can link to.
 */
const title = document.getElementById('statusTitle')
const note = document.getElementById('statusNote')
const retry = document.getElementById('retry')

const params = new URLSearchParams(window.location.search)
const status = params.get('status')
const port = params.get('port')

function show(nextTitle, nextNote, canRetry) {
	title.textContent = nextTitle
	note.textContent = nextNote
	// Without a launcher port there is nothing to hand the sign-in back to, so
	// retrying here would only sign the browser into the site.
	const retryable = Boolean(canRetry && port)
	retry.hidden = !retryable
	if (retryable) retry.href = `/api/auth/login?port=${encodeURIComponent(port)}`
}

if (status === 'ok') {
	show('Giriş tamamlandı.', "Launcher'a dönebilirsin.", false)
} else if (status === 'banned') {
	show('Bu hesap yasaklı.', "Bu Discord hesabı Blockium'dan yasaklanmış.", false)
} else if (status === 'cancelled') {
	show('Giriş iptal edildi.', "Launcher'dan yeniden deneyebilirsin.", true)
} else if (status === 'unconfigured') {
	show('Giriş şu an kullanılamıyor.', 'Sunucuda Discord ayarları eksik.', false)
} else if (status) {
	show('Giriş tamamlanamadı.', "Launcher'dan yeniden deneyebilirsin.", true)
} else if (port) {
	// A launcher is waiting on this port; hand the browser straight to Discord.
	window.location.replace(`/api/auth/login?port=${encodeURIComponent(port)}`)
} else {
	show(
		"Girişe Blockium Launcher'dan başla.",
		'Bu sayfa yalnızca launcher girişini tamamlar. Girişi launcher içindeki Discord düğmesinden başlat.',
		false,
	)
}
