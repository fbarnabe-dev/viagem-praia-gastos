import * as F from './vendor/fb.js';

const firebaseConfig = {
  apiKey: "AIzaSyCm_WLjLsJ0yaxl6IzrCRUqPbh0Pypesms",
  authDomain: "viagem-praia-efa5f.firebaseapp.com",
  projectId: "viagem-praia-efa5f",
  storageBucket: "viagem-praia-efa5f.firebasestorage.app",
  messagingSenderId: "1024828540613",
  appId: "1:1024828540613:web:e106548d41ec380f7612ac"
};

const $ = id => document.getElementById(id);
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

const app = F.initializeApp(firebaseConfig);
let fs;
try {
  fs = F.initializeFirestore(app, {
    localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
    experimentalAutoDetectLongPolling: true,
  });
} catch (e) {
  fs = F.initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
}

const norm = c => (c || '').trim().replace(/[^A-Za-z0-9_-]/g, '');
async function sha(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
function randomCode(n) {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  const r = crypto.getRandomValues(new Uint8Array(n));
  return [...r].map(x => a[x % a.length]).join('');
}
const adminRef = code => F.doc(fs, 'groups/' + code + '/meta/admin');

// true = existe, false = não existe, null = não deu para verificar (sem conexão)
async function groupExists(code) {
  try { return (await F.getDoc(adminRef(code))).exists(); } catch (e) { return null; }
}

function showGate(msg) {
  $('appWrap').hidden = true;
  $('gate').hidden = false;
  const m = $('gateMsg');
  if (msg) { m.textContent = msg; m.hidden = false; } else { m.hidden = true; }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

function loadApp() {
  const s = document.createElement('script');
  s.src = 'app.js';
  document.body.appendChild(s);
}

function start(code) {
  lsSet('praia.group', code);
  try { history.replaceState(null, '', '#' + code); } catch (e) {}
  window.__GROUP = code;
  const P = 'groups/' + code + '/';

  const clean = d => JSON.parse(JSON.stringify(d));
  const report = e => window.dispatchEvent(new CustomEvent('praia-error', { detail: e }));
  const wrapSnap = d => ({
    id: d.id,
    exists: typeof d.exists === 'function' ? d.exists() : !!d.exists,
    data: () => d.data(),
    metadata: { fromCache: d.metadata.fromCache, hasPendingWrites: d.metadata.hasPendingWrites },
  });

  // Gravações não esperam o servidor: com o celular offline, o gasto fica
  // guardado e é enviado quando a conexão volta.
  function mkDoc(ref) {
    return {
      id: ref.id, path: ref.path,
      get: async () => wrapSnap(await F.getDoc(ref)),
      set: d => { F.setDoc(ref, clean(d)).catch(report); return Promise.resolve(); },
      update: d => { F.updateDoc(ref, clean(d)).catch(report); return Promise.resolve(); },
      delete: () => { F.deleteDoc(ref).catch(report); return Promise.resolve(); },
      onSnapshot: (next, err) => F.onSnapshot(ref, s => next(wrapSnap(s)), err),
    };
  }
  function mkCol(path) {
    const c = F.collection(fs, P + path);
    const build = cons => ({
      orderBy: (f, dir) => build([...cons, F.orderBy(f, dir)]),
      limit: n => build([...cons, F.limit(n)]),
      onSnapshot: (next, err) => F.onSnapshot(cons.length ? F.query(c, ...cons) : c, s => next({
        docs: s.docs.map(wrapSnap), size: s.size, empty: s.empty,
        metadata: { fromCache: s.metadata.fromCache },
      }), err),
    });
    return {
      ...build([]),
      doc: id => mkDoc(id ? F.doc(c, id) : F.doc(c)),
      add: async d => { const r = F.doc(c); F.setDoc(r, clean(d)).catch(report); return mkDoc(r); },
    };
  }
  const db = { collection: mkCol, doc: p => mkDoc(F.doc(fs, P + p)) };

  let dev = lsGet('praia.dev');
  if (!dev) { dev = crypto.randomUUID(); lsSet('praia.dev', dev); }
  const admKey = 'praia.adm.' + code; // guarda a chave do administrador neste aparelho
  const user = {
    can: async () => true,
    isOwner: async () => !!lsGet(admKey),
    id: async () => dev,
  };

  window.claude = { use: async n => (n === 'db' ? db : n === 'user' ? user : null) };
  window.__praia = {
    sha,
    unlockAdmin: async pw => {
      try {
        const s = await F.getDoc(adminRef(code));
        if (!s.exists()) return false;
        const { verifier, salt } = s.data();
        const k = await sha(salt + pw);
        if ((await sha(k)) !== verifier) return false;
        lsSet(admKey, k);
        return true;
      } catch (e) { return false; }
    },
    // Encerrar/reabrir: o banco só aceita se a chave do administrador for enviada
    // junto, num documento que ninguém consegue ler.
    setTrip: async (closed, by) => {
      const k = lsGet(admKey);
      if (!k) throw new Error('sem chave de administrador');
      const cmd = randomCode(24);
      const b = F.writeBatch(fs);
      b.set(F.doc(fs, P + 'adminCmd/' + cmd), { k, at: Date.now() });
      b.set(F.doc(fs, P + 'meta/trip'), { closed: !!closed, at: Date.now(), by: by || null, cmd });
      b.commit().catch(report);
    },
  };

  $('gate').hidden = true;
  $('appWrap').hidden = false;
  loadApp();
}

async function join(code, saved) {
  if (String(code).includes('#')) code = String(code).split('#').pop(); // aceita o link inteiro
  code = norm(code);
  if (!code) return showGate('Digite o código do grupo.');
  const ex = await groupExists(code);
  if (ex === false) return showGate('Código não encontrado. Confira o link ou o código.');
  if (ex === null && !saved) return showGate('Sem conexão para verificar o código. Tente de novo com internet.');
  start(code);
}

$('gjoin').addEventListener('click', () => join($('gcode').value, false));
$('gcode').addEventListener('keydown', e => { if (e.key === 'Enter') join($('gcode').value, false); });

let created = null;
$('gcreate').addEventListener('click', async () => {
  const pw = $('gpw').value;
  if (pw.length < 4) return showGate('Use uma senha de administrador com pelo menos 4 caracteres.');
  const btn = $('gcreate'); btn.disabled = true;
  try {
    const code = randomCode(24), salt = randomCode(16);
    const k = await sha(salt + pw);
    await F.setDoc(adminRef(code), { verifier: await sha(k), salt, createdAt: Date.now() });
    lsSet('praia.adm.' + code, k);
    created = code;
    $('gnew').textContent = location.origin + location.pathname + '#' + code;
    $('gcreated').hidden = false;
    $('gateMsg').hidden = true;
  } catch (e) {
    showGate('Não consegui criar o grupo. Confira a conexão e tente de novo.');
  }
  btn.disabled = false;
});
$('gcopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('gnew').textContent); $('gcopy').textContent = 'Copiado ✓'; }
  catch (e) { $('gcopy').textContent = 'Selecione o link acima e copie'; }
  setTimeout(() => ($('gcopy').textContent = 'Copiar link'), 2500);
});
$('gopen').addEventListener('click', () => { if (created) start(created); });

(async () => {
  const fromHash = norm(location.hash.slice(1));
  const saved = norm(lsGet('praia.group') || '');
  const code = fromHash || saved;
  if (code) await join(code, code === saved);
  else showGate();
})();
