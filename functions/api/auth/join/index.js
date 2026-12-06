import { cookie, currentUser, json, readCookie, origin } from '../../../_lib/index.js';
import {
	DISCORD_INVITE,
	guildStatus,
	isPlayAllowed,
	membershipMessage,
	refreshGuildStatus,
} from '../../../_lib/discord.js';

const PENDING_COOKIE = 'blockium_join_port';

/** Loopback port, or null when this is not a launcher sign-in. */
function launcherPort(value) {
	if (typeof value !== 'string' || !/^\d{2,5}$/.test(value)) return null;
	const port = Number(value);
	if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
	return port;
}

/**
 * Oyun kapısı adımı: giriş yapmış ama sunucuda olmayan üye buraya gelir.
 *
 * Sayfa launcher penceresinde açılır. Üye sunucuya katılıp "katıldım" dediğinde
 * üyelik Discord'dan tazelenir; şart sağlanınca launcher'a tek kullanımlık kod
 * gönderilir ve pencere kapanabilir.
 */
export async function onRequestGet({ request, env }) {
	const url = new URL(request.url);

	if (url.searchParams.get('check') === '1') {
		return check(request, env, url);
	}

	return page(request, env, url);
}

async function page(request, env, url) {
	const user = await currentUser(request, env);
	const port =
		launcherPort(url.searchParams.get('port') ?? '') ??
		launcherPort(readCookie(request, PENDING_COOKIE) ?? '');
	const secure = url.protocol === 'https:';
	const headers = new Headers({
		'content-type': 'text/html; charset=utf-8',
		'cache-control': 'no-store',
	});

	if (!user) {
		headers.set('Location', `${origin(request)}/api/auth/login${port ? `?port=${port}` : ''}`);
		return new Response(null, { status: 302, headers });
	}

	if (port) {
		headers.append('Set-Cookie', cookie(PENDING_COOKIE, String(port), { maxAge: 600, secure }));
	}

	const membership = await guildStatus(env, user.discord_id);
	if (isPlayAllowed(membership)) {
		headers.set(
			'Location',
			`/api/auth/join/finish?port=${encodeURIComponent(port ?? '')}`,
		);
		return new Response(null, { status: 302, headers });
	}

	const message = membershipMessage(membership);
	const name = escapeHtml(user.global_name || user.username || 'üye');
	headers.set('content-type', 'text/html; charset=utf-8');

	const body = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Sunucuya katıl — Blockium</title>
<meta name="robots" content="noindex" />
<link rel="stylesheet" href="/assets/fonts/fonts.css?v=2" />
<link rel="stylesheet" href="/assets/css/style.css?v=3" />
<link rel="stylesheet" href="/assets/css/hesap.css?v=2" />
<style>
  .join-steps { list-style: none; margin: 1.5rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.75rem; }
  .join-steps li { display: flex; gap: 0.75rem; align-items: flex-start; color: var(--text-secondary, #a5a5b4); }
  .join-steps b { color: var(--text-primary, #e8e8ee); font-weight: 600; }
  .join-num { display: inline-flex; align-items: center; justify-content: center; width: 1.5rem; height: 1.5rem; flex: none; border-radius: 999px; background: rgba(43,107,255,0.15); color: #5b8cff; font-size: 0.8rem; font-weight: 700; }
  .join-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-top: 1.75rem; }
  .join-status { margin-top: 1rem; font-size: 0.9rem; color: #a5a5b4; }
  .join-status.is-error { color: #ff7a7a; }
  .join-status.is-ok { color: #4ade80; }
</style>
</head>
<body>
<header class="topbar is-scrolled">
  <div class="wrap topbar-inner">
    <a class="brand" href="/">
      <img class="brand-logo" src="/assets/img/logo.png" alt="" width="40" height="40" />
      <span class="brand-name">Blockium<small>Launcher</small></span>
    </a>
  </div>
</header>
<main class="hesap-main wrap">
  <section class="hesap-gate">
    <h1>Son adım: Discord sunucusuna katıl</h1>
    <p class="hesap-note">
      Merhaba <b>${name}</b>. Oynamaya başlamadan önce Blockium Discord sunucusunda olman
      gerekiyor.
    </p>
    <ol class="join-steps">
      <li><span class="join-num">1</span><span><b>Sunucuya katıl.</b> Aşağıdaki düğme Discord'u açar.</span></li>
      <li><span class="join-num">2</span><span><b>Discord'da onayla.</b> Katılımın birkaç saniye içinde yayılır.</span></li>
      <li><span class="join-num">3</span><span><b>Bu sayfaya dön</b> ve "Katıldım, kontrol et" düğmesine bas.</span></li>
    </ol>
    <div class="join-actions">
      <a class="btn btn--primary" href="${DISCORD_INVITE}" target="_blank" rel="noopener noreferrer">
        Discord sunucusuna katıl
      </a>
      <button class="btn btn--ghost" type="button" id="check">Katıldım, kontrol et</button>
    </div>
    <p class="join-status" id="status" role="status">${escapeHtml(message.message)}</p>
  </section>
</main>
<script>
  const statusEl = document.getElementById('status')
  const checkBtn = document.getElementById('check')
  checkBtn.addEventListener('click', async () => {
    checkBtn.disabled = true
    statusEl.className = 'join-status'
    statusEl.textContent = 'Kontrol ediliyor…'
    try {
      const response = await fetch('/api/auth/join?check=1${port ? `&port=${port}` : ''}', {
        headers: { accept: 'application/json' },
      })
      const data = await response.json()
      if (data.allowed) {
        statusEl.className = 'join-status is-ok'
        statusEl.textContent = 'Üyelik doğrulandı. Launcher\\'a dönüyorsun…'
        window.location.replace(data.next)
        return
      }
      statusEl.className = 'join-status is-error'
      statusEl.textContent = data.message || 'Henüz doğrulanamadı. Birkaç saniye sonra tekrar dene.'
    } catch {
      statusEl.className = 'join-status is-error'
      statusEl.textContent = 'Bağlantı kurulamadı. Tekrar dene.'
    }
    checkBtn.disabled = false
  })
</script>
</body>
</html>`;

	return new Response(body, { status: 200, headers });
}

/** "Katıldım" düğmesinin çağırdığı JSON kontrolü. */
async function check(request, env, url) {
	const user = await currentUser(request, env);
	if (!user) return json({ error: 'unauthorized', code: 'sign_in_required' }, 401);

	const port =
		launcherPort(url.searchParams.get('port') ?? '') ??
		launcherPort(readCookie(request, PENDING_COOKIE) ?? '');

	const membership = await refreshGuildStatus(env, user.discord_id);
	const allowed = isPlayAllowed(membership);
	const message = membershipMessage(membership);

	return json({
		allowed,
		member: Boolean(membership.member),
		role: Boolean(membership.role),
		reason: message.code,
		message: message.message,
		invite: DISCORD_INVITE,
		next: allowed
			? port
				? `/api/auth/join/finish?port=${port}`
				: '/hesap/'
			: null,
	});
}

function escapeHtml(value) {
	return String(value)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}
