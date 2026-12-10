import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');

function loadTs(file, mocks = {}) {
  const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const mod = { exports: {} };
  const loader = (specifier) => {
    if (specifier in mocks) return mocks[specifier];
    if (specifier.endsWith('.css')) return new Proxy({}, { get: (_t, prop) => String(prop) });
    if (specifier === 'lucide-react') return new Proxy({}, { get: (_t, prop) => String(prop) });
    return require(specifier);
  };
  vm.runInThisContext('(function(require,module,exports){' + code + '\n})')(loader, mod, mod.exports);
  return mod.exports;
}

const apiMock = loadTs('../../src/lib/api.ts');
const authModule = loadTs('../../src/lib/auth.ts', { './api': apiMock });
const { getStoredUserRole, resolveClientUserRole } = authModule;
const nextConfig = loadTs('../../next.config.ts').default;

function setupBrowser(t, role, pathname = '/dashboard') {
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.localStorage;
  const previousNavigator = globalThis.navigator;
  const previousNotification = globalThis.Notification;
  const store = new Map();
  if (role === 'SUPER_ADMIN') store.set('super_admin_user', JSON.stringify({ id: 'u1', role }));
  else if (role === 'SCHOOL_ADMIN' || role === 'TEACHER') store.set('school_admin_user', JSON.stringify({ id: 'u1', role }));
  else if (role === 'STUDENT') store.set('lms_user', JSON.stringify({ id: 'u1', role }));

  globalThis.localStorage = {
    getItem: (key) => store.get(key) || null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  };
  globalThis.window = {
    location: { origin: 'https://klevro.example', pathname, search: '', replace: () => {} },
    innerWidth: 1280,
    isSecureContext: true,
    PushManager: function PushManager() {},
    Notification: { permission: 'default' },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      serviceWorker: { getRegistration: async () => null },
    },
  });
  globalThis.PushManager = function PushManager() {};
  globalThis.Notification = { permission: 'default' };

  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    if (previousNavigator === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: previousNavigator });
    if (previousNotification === undefined) delete globalThis.Notification;
    else globalThis.Notification = previousNotification;
    delete globalThis.PushManager;
  });

  return store;
}

function createHarness() {
  const states = [];
  const effects = [];
  const refs = [];
  let stateIndex = 0;
  let refIndex = 0;

  const reactMock = {
    default: { memo: (x) => x },
    useState: (initial) => {
      const idx = stateIndex++;
      if (!(idx in states)) states[idx] = typeof initial === 'function' ? initial() : initial;
      return [
        states[idx],
        (next) => {
          states[idx] = typeof next === 'function' ? next(states[idx]) : next;
        },
      ];
    },
    useEffect: (fn) => {
      effects.push(fn);
    },
    useCallback: (fn) => fn,
    useRef: (initial) => {
      const idx = refIndex++;
      if (!(idx in refs)) refs[idx] = { current: initial };
      return refs[idx];
    },
  };

  const jsxMock = {
    jsx: (type, props) => ({ type, props }),
    jsxs: (type, props) => ({ type, props }),
    Fragment: 'Fragment',
  };

  function render(Component, props = {}) {
    stateIndex = 0;
    refIndex = 0;
    effects.length = 0;
    return Component(props);
  }

  function collectTypes(node, acc = []) {
    if (!node || typeof node !== 'object') return acc;
    if (Array.isArray(node)) {
      node.forEach((child) => collectTypes(child, acc));
      return acc;
    }
    if (node.type) acc.push(node.type);
    if (node.props?.children) collectTypes(node.props.children, acc);
    return acc;
  }

  return { reactMock, jsxMock, render, effects, collectTypes };
}

const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 15));
};

test('getStoredUserRole and resolveClientUserRole resolve staff and student roles cleanly', async (t) => {
  setupBrowser(t, 'SCHOOL_ADMIN', '/dashboard');
  assert.equal(getStoredUserRole('/dashboard'), 'SCHOOL_ADMIN');
  assert.equal(await resolveClientUserRole('/dashboard'), 'SCHOOL_ADMIN');

  globalThis.localStorage.removeItem('school_admin_user');
  assert.equal(getStoredUserRole('/dashboard'), null);

  t.mock.method(globalThis, 'fetch', async () => Response.json({ authenticated: true, user: { id: 'a1', role: 'SCHOOL_ADMIN' } }));
  assert.equal(await resolveClientUserRole('/dashboard'), 'SCHOOL_ADMIN');
});

test('DashboardLayout renders Leaderboard and CompetitionShortcut only for STUDENT role', async (t) => {
  const Leaderboard = function LeaderboardStub() { return null; };
  const CompetitionShortcut = function CompetitionShortcutStub() { return null; };

  for (const role of ['SCHOOL_ADMIN', 'SUPER_ADMIN', 'TEACHER', 'STUDENT']) {
    setupBrowser(t, role, '/dashboard');
    const harness = createHarness();
    const DashboardLayout = loadTs('../../src/components/DashboardLayout.tsx', {
      react: harness.reactMock,
      'react/jsx-runtime': harness.jsxMock,
      './Sidebar': () => null,
      './SuperAdminSidebar': () => null,
      './Header': () => null,
      'next/navigation': { usePathname: () => '/dashboard' },
      '@/contexts/LanguageContext': { useLanguage: () => ({ t: (k) => k, language: 'en' }) },
      '@/components/AdminErrorBridge': () => null,
      '@/components/OfflineBanner': { OfflineBanner: () => null },
      '@/components/competitions/CompetitionShortcut': CompetitionShortcut,
      '@/components/competitions/Leaderboard': Leaderboard,
      '@/lib/auth': { getStoredUserRole, resolveClientUserRole },
    }).default;

    harness.render(DashboardLayout, { children: null });
    const cleanups = harness.effects.map((fx) => fx());
    await flush();
    const tree = harness.render(DashboardLayout, { children: null });
    const types = harness.collectTypes(tree);
    cleanups.forEach((fn) => typeof fn === 'function' && fn());

    if (role === 'STUDENT') {
      assert.ok(types.includes(Leaderboard), `${role} should mount Leaderboard`);
      assert.ok(types.includes(CompetitionShortcut), `${role} should mount CompetitionShortcut`);
    } else {
      assert.ok(!types.includes(Leaderboard), `${role} must not mount Leaderboard`);
      assert.ok(!types.includes(CompetitionShortcut), `${role} must not mount CompetitionShortcut`);
    }
  }
});

test('StudentOverview redirects staff roles without calling student stats, AI insight, or certificates', async (t) => {
  for (const [role, expectedRedirect] of [
    ['SCHOOL_ADMIN', '/school-admin'],
    ['TEACHER', '/school-admin'],
    ['SUPER_ADMIN', '/super-admin'],
  ]) {
    setupBrowser(t, role, '/dashboard');
    const redirects = [];
    const requests = [];
    const StudentAiInsight = function StudentAiInsightStub() { return null; };
    const DashboardCertificates = function DashboardCertificatesStub() { return null; };
    const CompetitionShortcut = function CompetitionShortcutStub() { return null; };

    const harness = createHarness();
    const StudentOverview = loadTs('../../src/components/dashboard/StudentOverview.tsx', {
      react: harness.reactMock,
      'react/jsx-runtime': harness.jsxMock,
      'next/link': 'Link',
      'next/image': 'Image',
      'next/navigation': { useRouter: () => ({ replace: (url) => redirects.push(url) }) },
      '@/components/DashboardLayout': ({ children }) => children,
      '@/components/student/ReferenceIcon': () => null,
      '@/components/student/SubjectArtwork': () => null,
      './DashboardCertificates': DashboardCertificates,
      '@/components/ai/StudentAiInsight': StudentAiInsight,
      '@/components/competitions/CompetitionShortcut': CompetitionShortcut,
      '@/lib/student-stats': {
        fetchStudentStats: async () => {
          requests.push('/api/student/stats');
          return {};
        },
      },
      '@/lib/auth': { getStoredUserRole, resolveClientUserRole },
      '@/lib/egyptTime': { formatEgyptDateTime: () => '' },
      '@/lib/studentLocale': { studentContentText: () => '' },
      '@/contexts/LanguageContext': { useLanguage: () => ({ language: 'en' }) },
    }).default;

    const initialTree = harness.render(StudentOverview);
    const initialTypes = harness.collectTypes(initialTree);
    assert.ok(!initialTypes.includes(StudentAiInsight), `${role} must not mount StudentAiInsight initially`);
    assert.ok(!initialTypes.includes(DashboardCertificates), `${role} must not mount DashboardCertificates initially`);
    assert.ok(!initialTypes.includes(CompetitionShortcut), `${role} must not mount CompetitionShortcut initially`);

    const cleanups = harness.effects.map((fx) => fx());
    await flush();
    cleanups.forEach((fn) => typeof fn === 'function' && fn());
    assert.deepEqual(redirects, [expectedRedirect]);
    assert.deepEqual(requests, []);
  }
});

test('CompetitionHub redirects staff before mounting Leaderboard and calling /api/competitions/leaderboard', async (t) => {
  setupBrowser(t, 'SCHOOL_ADMIN', '/competitions');
  const redirects = [];
  const apiCalls = [];
  const Leaderboard = function LeaderboardStub() { return null; };

  const harness = createHarness();
  const CompetitionHub = loadTs('../../src/components/competitions/CompetitionHub.tsx', {
    react: harness.reactMock,
    'react/jsx-runtime': harness.jsxMock,
    'next/link': 'Link',
    'next/image': 'Image',
    'next/navigation': {
      useRouter: () => ({ replace: (url) => redirects.push(url) }),
      useSearchParams: () => new URLSearchParams(),
    },
    '@/components/DashboardLayout': ({ children }) => children,
    '@/components/student/LearningBackdrop': () => null,
    '@/contexts/LanguageContext': { useLanguage: () => ({ language: 'en' }) },
    '@/lib/auth': { checkAuthSession: async () => ({ authenticated: true, user: { id: 'a1', role: 'SCHOOL_ADMIN' } }) },
    './api': {
      competitionError: (c) => c,
      competitionRequest: async (path) => {
        apiCalls.push(path);
        return { items: [], policy: { enabled: true }, profile: { sound: true, motion: true, publicName: false } };
      },
    },
    './Leaderboard': Leaderboard,
  }).default;

  const tree = harness.render(CompetitionHub);
  assert.ok(!harness.collectTypes(tree).includes(Leaderboard));
  const cleanups = harness.effects.map((fx) => fx());
  await flush();
  const afterTree = harness.render(CompetitionHub);
  assert.ok(!harness.collectTypes(afterTree).includes(Leaderboard));
  cleanups.forEach((fn) => typeof fn === 'function' && fn());
  assert.deepEqual(redirects, ['/school-admin/competitions']);
  assert.deepEqual(apiCalls, []);
});

test('NotificationsPage skips /api/push/config and /api/push/devices when role is not STUDENT', async (t) => {
  for (const role of ['SCHOOL_ADMIN', 'STUDENT']) {
    setupBrowser(t, role, '/notifications');
    const calls = [];
    const harness = createHarness();
    const NotificationsPage = loadTs('../../src/components/platform/NotificationsPage.tsx', {
      react: harness.reactMock,
      'react/jsx-runtime': harness.jsxMock,
      'next/link': 'Link',
      '@/components/DashboardLayout': ({ children }) => children,
      '@/contexts/LanguageContext': { useLanguage: () => ({ language: 'en' }) },
      '@/lib/api': {
        apiFetch: async (url) => {
          calls.push(String(url));
          if (String(url).startsWith('/api/notifications')) {
            return Response.json({ items: [], total: 0, inboxTotal: 0, unread: 0 });
          }
          if (String(url) === '/api/push/config') {
            return Response.json({ enabled: true, publicKey: 'abc' });
          }
          return Response.json({ devices: [] });
        },
      },
      '@/lib/auth': { getStoredUserRole, resolveClientUserRole },
      '@/components/student/LearningBackdrop': () => null,
    }).default;

    harness.render(NotificationsPage);
    const cleanups = harness.effects.map((fx) => fx());
    await flush();
    cleanups.forEach((fn) => typeof fn === 'function' && fn());

    if (role === 'SCHOOL_ADMIN') {
      assert.ok(!calls.includes('/api/push/config'), 'SCHOOL_ADMIN must not request /api/push/config');
      assert.ok(!calls.includes('/api/push/devices'), 'SCHOOL_ADMIN must not request /api/push/devices');
    } else {
      assert.ok(calls.includes('/api/push/config'), 'STUDENT must request /api/push/config');
    }
  }
});

test('next.config.ts disables Next.js image optimization to prevent upstream image fetches and RAM pressure', () => {
  assert.equal(nextConfig.images?.unoptimized, true);
});

test('frontend Dockerfile and package.json install procps and configure PM2 memory limit above V8 heap', () => {
  const dockerfile = fs.readFileSync(new URL('../../Dockerfile', import.meta.url), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

  assert.match(dockerfile, /\bprocps\b/);
  const heapMatch = dockerfile.match(/--max-old-space-size=(\d+)/);
  const restartMatch = dockerfile.match(/--max-memory-restart",\s*"(\d+)M"/);
  assert.ok(heapMatch, 'Dockerfile must set --max-old-space-size');
  assert.ok(restartMatch, 'Dockerfile must set --max-memory-restart');
  assert.ok(Number(restartMatch[1]) > Number(heapMatch[1]), 'PM2 --max-memory-restart must exceed V8 heap size');
  assert.match(pkg.scripts.start, new RegExp(`--max-memory-restart ${restartMatch[1]}M`));
});
