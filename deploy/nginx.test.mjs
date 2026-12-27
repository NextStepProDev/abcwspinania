/**
 * deploy/nginx.conf in a real nginx, with a stand-in for the application
 * behind it that says what reached it.
 *
 *   node deploy/nginx.test.mjs        (needs Docker and openssl, nothing else)
 *
 * What it is for: nginx chooses the rule (limits, cache headers, closed
 * paths) by the DECODED and tidied path, and passes the application the path
 * exactly as it was sent. An address the two read differently gets the rule of
 * one thing and the answer of another: until 26.12.2026
 * `/api/camp-registrations/12%2f..%2f..%2fmedia%2ffile%2fx.jpg` got the photo
 * rule ("public, keep for a month", no limit) and the answer was a child's
 * registration form. `nginx -t` is happy with such a file; only asking shows it.
 *
 * Run by .github/workflows/nginx.yml whenever the config changes.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import https from 'node:https'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { after, before } from 'node:test'

const HERE = import.meta.dirname
const CONFIG = readFileSync(path.join(HERE, 'nginx.conf'), 'utf8')
// The very image production runs, so a bump there is tested here.
const IMAGE = /image: (nginx:\S+)/.exec(
  readFileSync(path.join(HERE, 'docker-compose.prod.yml'), 'utf8'),
)?.[1]

/**
 * The application's stand-in: answers 200 (or 404 for `?status=404`), with a
 * Cache-Control of its own only when asked (`?cc=…`), and repeats what it was sent.
 * Every caller counts as Cloudflare here, so a test can be any visitor it likes.
 */
const STAND_IN = `
set_real_ip_from 0.0.0.0/0;
server {
    listen 127.0.0.1:3000;
    client_max_body_size 0;
    access_log off; # Its own lines, in the image's format, are not under test.
    location / {
        add_header X-App-Path $request_uri always;
        add_header X-App-Real-Ip $http_x_real_ip always;
        add_header X-App-Forwarded-Proto $http_x_forwarded_proto always;
        add_header Cache-Control $arg_cc always;
        if ($arg_status = 404) { return 404; }
        return 200 "ok";
    }
}
`

let dir
let container
let port
let visitors = 0

const docker = (...args) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    timeout: 30_000,
    killSignal: 'SIGKILL',
  }).trim()

/** A visitor nobody has been yet — every test has its own limits budget. */
function newVisitor() {
  visitors += 1
  return `198.51.100.${visitors}`
}

function ask(target, { method = 'GET', visitor = newVisitor(), headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        host: '127.0.0.1',
        port,
        path: target,
        method,
        servername: 'abcwspinania.info',
        rejectUnauthorized: false,
        agent: false,
        headers: {
          Host: 'abcwspinania.info',
          'CF-Connecting-IP': visitor,
          ...headers,
        },
      },
      (response) => {
        response.resume()
        response.on('end', () => {
          // A 413 comes before the whole body is sent; the rest of it would
          // keep the connection, and this process, waiting.
          request.destroy()
          resolve({
            status: response.statusCode,
            headers: response.headers,
            /** The path as the application got it; undefined = nginx answered itself. */
            app: response.headers['x-app-path'],
            visitor,
          })
        })
      },
    )
    request.setTimeout(10_000, () => request.destroy(new Error(`${target}: no answer`)))
    request.on('error', reject)
    request.end(body)
  })
}

before(async () => {
  assert.ok(IMAGE, 'no nginx image in docker-compose.prod.yml')
  dir = mkdtempSync(path.join(tmpdir(), 'abc-nginx-'))
  for (const [cert, key] of [
    ['fullchain.pem', 'privkey.pem'],
    ['szkolawspinaczkowa-origin.pem', 'szkolawspinaczkowa-origin.key'],
  ]) {
    execFileSync(
      'openssl',
      `req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=test -keyout ${path.join(dir, key)} -out ${path.join(dir, cert)}`.split(
        ' ',
      ),
      { stdio: 'ignore' },
    )
  }
  assert.ok(CONFIG.includes('server app:3000;'), 'the upstream line changed — fix this test')
  writeFileSync(
    path.join(dir, 'default.conf'),
    CONFIG.replace('server app:3000;', 'server 127.0.0.1:3000;'),
  )
  writeFileSync(path.join(dir, 'stand-in.conf'), STAND_IN)
  // Copied in, not mounted: a mount depends on what Docker may read on this
  // machine, and on a Mac a stuck one hangs without a word (26.12.2026).
  container = docker('create', '-p', '127.0.0.1::443', IMAGE)
  docker('cp', `${dir}/.`, `${container}:/etc/nginx/certs/`)
  for (const file of ['default.conf', 'stand-in.conf']) {
    docker('cp', path.join(dir, file), `${container}:/etc/nginx/conf.d/${file}`)
  }
  docker('start', container)
  port = Number(docker('port', container, '443/tcp').split('\n')[0].split(':').at(-1))
  for (let attempt = 1; ; attempt++) {
    try {
      await ask('/')
      return
    } catch (error) {
      if (attempt === 40) {
        console.error(docker('logs', container))
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
})

after(() => {
  if (container) docker('rm', '-f', container)
  if (dir) rmSync(dir, { recursive: true, force: true })
})

/** All of `targets` at once; the ones for which `wrong` says something. */
async function wrongOnes(targets, wrong, options) {
  const answers = await Promise.all(targets.map((t) => ask(t, options)))
  return answers.flatMap((answer, i) => {
    const reason = wrong(answer)
    return reason ? [`${targets[i]} — ${reason}`] : []
  })
}

test('a path nginx and the application would read differently is refused', async () => {
  const targets = [
    '/api/camp-registrations/12%2f..%2f..%2fmedia%2ffile%2fx.jpg',
    '/api/bookings/7%2F..%2F..%2Fgallery-photos%2Ffile%2Fx.jpg',
    '/api/users/1%2f..%2f..%2fhero-wide-photos%2ffile%2fx.jpg',
    '/kursy/..%2fapi%2fmedia%2ffile%2fx',
    '/api/media/file/../../users/login',
    '/api/media/file/..',
    '/api/media/file/./x.jpg',
    '/images/%2e%2e/api/users/login',
    '/images/.%2E/api/users/login',
    '/images/..%5c..%5capi/users/login',
    '/images/\\..\\..\\api/users/login',
  ]
  const wrong = await wrongOnes(targets, (a) =>
    a.status === 400 && a.app === undefined
      ? null
      : `HTTP ${a.status}, ${a.app ? 'reached the application' : 'stopped'}, Cache-Control: ${a.headers['cache-control']}`,
  )
  assert.deepEqual(wrong, [])
})

test('ordinary addresses reach the application untouched', async () => {
  const targets = [
    '/',
    '/kursy/wspinaczka-w-g%C3%B3rach',
    '/_next/image?url=%2Fapi%2Fmedia%2Ffile%2Fskaly-750x500.jpg&w=640&q=75',
    '/logowanie?next=%2Fkonto%2F..%2Fkonto',
    '/api/media/file/zdj%C4%99cie%20z%20obozu.jpg',
    '/api/media/file/a..b.jpg',
    '/api/gallery-photos/file/IMG_2024.JPG',
    '/api/bookings?where[and][0][kind][equals]=camp&sort=-sessionStart',
    '/api/bookings?where%5Bemail%5D%5Bequals%5D=jan%2Ftest%5C@example.com',
    '/.well-known/security.txt',
    '/index.php/kursy/kurs-skalny',
    '/obozy/rejestracja/umowa?token=abc',
  ]
  const wrong = await wrongOnes(targets, (a) =>
    a.status === 200 ? null : `HTTP ${a.status} (application saw: ${a.app})`,
  )
  assert.deepEqual(wrong, [])
  for (const target of targets) assert.equal((await ask(target)).app, target)
})

test('a login path spelled another way does not slip past its limit', async () => {
  // Payload matches its paths ignoring case; an exact nginx path does not.
  const wrong = await wrongOnes(
    [
      '/api/users/LOGIN',
      '/api/users/Login',
      '/api/users/Reset-Password',
      '/api/users/FORGOT-password',
      '/api/users/%4cOGIN',
      '/api/customers/LOGIN',
      '/api/customers/Unlock',
      '/api/customers/Verify/some-token',
      '/api/customers/First-Register',
      '/api/customers/Forgot-Password',
    ],
    (a) => (a.status === 404 && a.app === undefined ? null : `HTTP ${a.status}, app: ${a.app}`),
    { method: 'POST' },
  )
  assert.deepEqual(wrong, [])
  assert.equal((await ask('/api/users/login', { method: 'POST' })).app, '/api/users/login')
  assert.equal((await ask('/api/customers/login', { method: 'POST' })).app, '/api/customers/login')
})

const PHOTOS = [
  '/api/media/file/x.jpg',
  '/api/gallery-photos/file/x.jpg',
  '/api/hero-wide-photos/file/x.jpg',
  '/api/hero-tall-photos/file/x.jpg',
]

test('photos: kept for a month, only when they are photos', async () => {
  for (const photo of PHOTOS) {
    const found = await ask(photo)
    assert.match(found.headers['cache-control'], /^public, max-age=2592000/, photo)
    // An address without a photo is not "public for a month": uploaded a
    // minute later, the photo would stay a 404 for whoever asked too early.
    const missing = await ask(`${photo}?status=404`)
    assert.equal(missing.status, 404)
    assert.doesNotMatch(missing.headers['cache-control'] ?? '', /public/, `${photo} as a 404`)
  }
  const image = await ask('/images/none.jpg?status=404')
  assert.doesNotMatch(image.headers['cache-control'] ?? '', /public/)
})

test('photo and image addresses only give, they take nothing', async () => {
  const targets = [...PHOTOS, '/images/x.jpg', '/logo/x.svg']
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    const wrong = await wrongOnes(
      targets,
      (a) =>
        a.status === 403 && a.app === undefined
          ? null
          : `${method} HTTP ${a.status}, app: ${a.app}`,
      { method },
    )
    assert.deepEqual(wrong, [])
  }
  assert.equal((await ask(PHOTOS[0], { method: 'HEAD' })).status, 200)
})

test('only uploading a file may send more than 2 MB', async () => {
  const megabytes = (n) => Buffer.alloc(n * 1024 * 1024)
  const uploads = [
    ['POST', '/api/media?depth=0&fallback-locale=null'],
    ['PATCH', '/api/media/12?depth=0'],
    ['POST', '/api/gallery-photos'],
    ['POST', '/api/hero-wide-photos'],
    ['PATCH', '/api/hero-tall-photos/3'],
    ['POST', '/api/private-files'],
  ]
  for (const [method, target] of uploads) {
    assert.equal((await ask(target, { method, body: megabytes(24) })).status, 200, target)
  }
  assert.equal((await ask('/api/media', { method: 'POST', body: megabytes(26) })).status, 413)
  for (const target of ['/api/messages', '/api/users/login', '/api/posts', '/kontakt', '/admin']) {
    const big = await ask(target, { method: 'POST', body: megabytes(3) })
    assert.equal(big.status, 413, target)
    assert.equal(big.app, undefined, target)
    assert.equal((await ask(target, { method: 'POST', body: megabytes(1) })).status, 200, target)
  }
})

test('answers of the API are never kept on the way', async () => {
  const targets = [
    '/api/camp-registrations/12.pdf',
    '/api/bookings/7',
    '/api/bookings/7%20.pdf',
    '/api/customers/me',
    '/api/users/login',
    '/api/customers/login',
    '/api/customers/first-register',
    '/api/customers/LOGIN',
    '/api/private-files/file/podpis.png',
    '/api/bookings/7?status=404',
  ]
  const wrong = await wrongOnes(targets, (a) =>
    a.headers['cache-control'] === 'private, no-store'
      ? null
      : `Cache-Control: ${a.headers['cache-control']}`,
  )
  assert.deepEqual(wrong, [])
  // The application's own answer stands, once.
  assert.equal((await ask('/api/bookings/7?cc=no-cache')).headers['cache-control'], 'no-cache')
  // Pages keep theirs too: nothing is added outside /api.
  assert.equal((await ask('/kursy')).headers['cache-control'], undefined)
})

test('the application always learns the visitor’s real address, never a made-up one', async () => {
  const targets = [
    '/',
    '/kontakt',
    '/logowanie',
    '/obozy/rejestracja',
    '/api/bookings/7',
    '/api/users/login',
    '/api/users/first-register',
    '/api/users/forgot-password',
    '/api/users/reset-password',
    '/api/users/unlock',
    '/api/customers/login',
    '/api/media/12',
    '/images/x.jpg',
    ...PHOTOS,
  ]
  const wrong = await wrongOnes(
    targets,
    (a) =>
      a.headers['x-app-real-ip'] === a.visitor && a.headers['x-app-forwarded-proto'] === 'https'
        ? null
        : `X-Real-IP ${a.headers['x-app-real-ip']} for the visitor ${a.visitor}`,
    { headers: { 'X-Real-IP': '6.6.6.6', 'X-Forwarded-Proto': 'http' } },
  )
  assert.deepEqual(wrong, [])
})

test('every rule that passes a request on says who it comes from', () => {
  // For the rule nobody has written yet: a new block copied without these
  // lines works in every other respect.
  const blocks = CONFIG.replace(/^\s*#.*$/gm, '')
    .split(/\n\s*location /)
    .slice(1)
    .filter((b) => b.includes('proxy_pass'))
  assert.ok(blocks.length >= 13, `only ${blocks.length} found — has the file changed shape?`)
  for (const block of blocks) {
    for (const line of [
      'proxy_http_version 1.1;',
      'proxy_set_header Connection "";',
      'proxy_set_header Host $host;',
      'proxy_set_header X-Real-IP $remote_addr;',
    ]) {
      assert.ok(block.includes(line), `location ${block.split('\n')[0]} lacks: ${line}`)
    }
  }
})

test('the login limit counts per visitor', async () => {
  const visitor = newVisitor()
  const answers = []
  for (let i = 0; i < 13; i++) {
    answers.push((await ask('/api/users/login', { method: 'POST', visitor })).status)
  }
  assert.equal(answers.filter((s) => s === 200).length, 11, answers.join(' '))
  assert.equal(answers.at(-1), 429)
  assert.equal((await ask('/api/users/login', { method: 'POST' })).status, 200)
})

test('every location is under a limit of requests', () => {
  // `limit_req` is inherited only by a location without one of its own: the
  // form limits (submissions only) silently switched the general one off.
  const server = CONFIG.slice(CONFIG.lastIndexOf('server_name abcwspinania.info;'))
  const [common, ...blocks] = server.split(/\n\s*location /)
  assert.match(common, /limit_req zone=site burst/)
  const forms = blocks.filter((b) => /limit_req zone=(site_actions|account_forms)/.test(b))
  assert.equal(forms.length, 2)
  for (const block of forms) {
    assert.match(block, /limit_req zone=site burst/, block.split('\n')[0])
  }
})

test('one visitor cannot flood the site, and nobody else pays for it', async () => {
  const visitor = newVisitor()
  const targets = (n, prefix) => Array.from({ length: n }, (_, i) => `${prefix}${i}`)
  // A page with a hundred photos, at once: nothing refused.
  const page = await Promise.all(
    targets(100, '/_next/image?url=%2Fimages%2F').map((t) => ask(t, { visitor })),
  )
  assert.deepEqual([...new Set(page.map((a) => a.status))], [200])
  const flood = []
  for (let round = 0; round < 5; round++) {
    flood.push(
      ...(await Promise.all(targets(80, `/kursy/x${round}-`).map((t) => ask(t, { visitor })))),
    )
  }
  const refused = flood.filter((a) => a.status !== 200)
  assert.ok(refused.length > 100, `only ${refused.length} of ${flood.length} refused`)
  // 429, not 503: "too many requests", not "the site is down".
  assert.deepEqual([...new Set(refused.map((a) => a.status))], [429])
  assert.equal((await ask('/kursy')).status, 200)
  // The account pages too, not only `location /`.
  const other = newVisitor()
  const account = await Promise.all(
    targets(300, '/logowanie?x=').map((t) => ask(t, { visitor: other })),
  )
  assert.ok(account.some((a) => a.status === 429))
})

test('the access log keeps no one-time link: no parameters, no previous page', async () => {
  const token = 'f00d'.repeat(16)
  const targets = [
    `/obozy/rejestracja?token=${token}`,
    `/konto/ustaw-haslo?token=${token}`,
    `/admin/reset/${token}`,
    `/api/customers/verify/${token}`,
    // Refused by nginx itself, and still logged.
    `/api/bookings/1%2f2?token=${token}`,
  ]
  const headers = { Referer: `https://abcwspinania.info/obozy/rejestracja?token=${token}` }
  await Promise.all(targets.map((t) => ask(t, { headers })))
  const marker = newVisitor()
  await ask('/log-marker?x=1', { visitor: marker, headers })
  // nginx writes the line after the answer.
  let log = ''
  for (let i = 0; i < 40 && !log.includes('/log-marker'); i++) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    log = docker('logs', container)
  }
  assert.doesNotMatch(log, new RegExp(token))
  // What an incident is read from stays: who, what, the answer.
  assert.match(log, new RegExp(`^${marker} .*"GET /log-marker HTTP/1.1" 200 `, 'm'))
  assert.match(log, /"GET \/obozy\/rejestracja HTTP/)
  assert.match(log, /"GET \/api\/bookings\/1%2f2 HTTP\/1.1" 400 /)
  assert.match(log, /"GET \/admin\/reset\/- HTTP/)
})

test('every server block writes that log', () => {
  // A block without the line falls back on the image's own format, with
  // parameters: the redirects from www and from port 80 get the same links.
  const blocks = CONFIG.split(/^server \{$/m).slice(1)
  assert.ok(blocks.length >= 7)
  for (const block of blocks) {
    assert.match(block, /^ {4}access_log \/var\/log\/nginx\/access\.log site;$/m)
  }
})
