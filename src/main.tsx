import { initClientLogBuffer } from './utils/clientLogBuffer';
import { logReloadDiagnostic } from './utils/reloadDiagnostics';
import { isKioskModeEnabled } from './lib/kioskMode';
import { installViewportCssVars } from './utils/viewportMetrics';
import { findMobileDragTarget, installGlobalImageDragPolicy } from './utils/imageDragPolicy';
import { isNonFatalClientRuntimeError } from './utils/globalErrorPolicy';
import { activateWaitingServiceWorker, resetAppRuntimeAndRestart } from './lib/pwaRecovery';
import {
  markPwaUpdateWaiting,
  registerPwaUpdateActivator,
} from './lib/pwaUpdateCoordinator';

const BOOT_DEBUG = import.meta.env.VITE_BOOT_DEBUG === 'true';
const IS_KIOSK_BOOT = isKioskModeEnabled();
const IS_LOCAL_RUNTIME = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
const ENABLE_LOCAL_PWA_TEST = import.meta.env.VITE_PWA_LOCAL_TEST === 'true';
const USER_AGENT = navigator.userAgent || '';
const IS_IN_APP_BROWSER = /kakao|instagram|fbav|fban|fb_iab|line/i.test(USER_AGENT);
const IS_ANDROID_KAKAO = /android/i.test(USER_AGENT) && /kakao/i.test(USER_AGENT);
const IS_EXTERNAL_API_GUIDE = /^\/external-event-api\/?$/.test(window.location.pathname);

// 카카오톡으로 공유된 API 안내 링크는 Android 외부 브라우저에서 우선 엽니다.
// Intent 실행이 차단된 경우 fallback 표시를 붙여 인앱에서도 반복 이동 없이 문서를 표시합니다.
if (IS_EXTERNAL_API_GUIDE && IS_ANDROID_KAKAO && !new URLSearchParams(window.location.search).has('inapp_fallback')) {
  const externalUrl = new URL(window.location.href);
  const fallbackUrl = new URL(externalUrl.href);
  fallbackUrl.searchParams.set('inapp_fallback', '1');
  const urlWithoutScheme = externalUrl.href.replace(/^https?:\/\//, '');
  window.location.href = `intent://${urlWithoutScheme}#Intent;scheme=https;package=com.android.chrome;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${encodeURIComponent(fallbackUrl.href)};end`;
}

initClientLogBuffer({ suppressConsoleInProd: import.meta.env.PROD });
const cleanupGlobalImageDragPolicy = installGlobalImageDragPolicy();
const cleanupViewportCssVars = installViewportCssVars();
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    cleanupGlobalImageDragPolicy();
    cleanupViewportCssVars();
  });
}
if (BOOT_DEBUG) {
    console.debug('%c[Main] JavaScript Bundle Execution Started', 'background: #4f46e5; color: white; font-weight: bold;');
}
(window as any).__APP_STARTED = true;

// [vite-plugin-pwa] SW 등록 — 빌보드 키오스크 페이지에서는 SW 격리
// 빌보드는 데이터/배포 실시간 동기화를 위해 SW 캐시를 사용하지 않음
if ((import.meta.env.DEV || IS_LOCAL_RUNTIME) && !ENABLE_LOCAL_PWA_TEST && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations()
    .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
    .catch(() => { });

  if ('caches' in window) {
    caches.keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .catch(() => { });
  }
}

if (import.meta.env.PROD && (!IS_LOCAL_RUNTIME || ENABLE_LOCAL_PWA_TEST) && !window.location.pathname.includes('/billboard/') && !IS_KIOSK_BOOT && !IS_IN_APP_BROWSER) {
  import('virtual:pwa-register').then((pwaModule) => {
    const registerSW = pwaModule?.registerSW;
    if (typeof registerSW !== 'function') return;
    const updateServiceWorker = registerSW({
      immediate: true,
      onNeedRefresh() {
        markPwaUpdateWaiting();
      },
      onRegisteredSW(swUrl: string, r: ServiceWorkerRegistration | undefined) {
        // 앱 포커스 복귀 시 SW 업데이트 체크 (visibilitychange)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && r) {
            r.update().catch(() => { });
          }
        });
        if (BOOT_DEBUG) console.debug('[SW] Registered:', swUrl);
      },
      onOfflineReady() {
        if (BOOT_DEBUG) console.debug('[SW] App ready to work offline');
      },
    });
    registerPwaUpdateActivator(async () => {
      // Wait for the actual activated state. The normal worker intentionally
      // does not claim existing tabs, so Workbox's controlling callback alone
      // cannot be the update completion signal.
      const activated = await activateWaitingServiceWorker();
      if (!activated) await updateServiceWorker(false);
    });
  }).catch((error) => {
    console.warn('[SW] Registration module unavailable; continuing without offline cache.', error);
  });
}

// [Vite 표준] 배포 후 old chunk hash가 서버에서 삭제되어 404가 날 때 자동 reload
// lazyWithRetry의 재시도보다 신뢰성 높은 Vite 공식 권장 방식 (Vite 4.4+)
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const retries = parseInt(sessionStorage.getItem('chunkRetries') || '0');
  const payload = (event as Event & { payload?: unknown }).payload as { message?: string; href?: string; path?: string } | undefined;
  if (retries >= 2) {
    logReloadDiagnostic({
      reason: 'vite_preload_error',
      phase: 'suppressed',
      trigger: 'vite:preloadError',
      retryCount: retries,
      message: payload?.message,
      extra: { payload },
    });
    return; // 2회 초과 시 포기 (서버 장애 등 무한루프 방지)
  }
  sessionStorage.setItem('chunkRetries', String(retries + 1));
  logReloadDiagnostic({
    reason: 'vite_preload_error',
    phase: 'execute',
    trigger: 'vite:preloadError',
    retryCount: retries + 1,
    message: payload?.message,
    extra: { payload },
  }, { beacon: true });
  window.location.reload();
});
// 앱이 정상 로드되면 카운터 초기화
window.addEventListener('load', () => {
  setTimeout(() => sessionStorage.removeItem('chunkRetries'), 3000);
});

import { StrictMode, useEffect, lazy, Suspense, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider, Navigate, useLocation } from 'react-router-dom';
import { authLogger } from './utils/authLogger';
import './i18n'
import './index.css'
import './styles/theme-completion.css'
import './styles/kiosk-mode.css'

authLogger.log('[Main] 🚀 App entry point reached');
import { isPWAMode } from './lib/pwaDetect'

// Mobile Drag & Drop Polyfill
import { polyfill } from 'mobile-drag-drop';
import { scrollBehaviourDragImageTranslateOverride } from "mobile-drag-drop/scroll-behaviour";

// [Critical Fix] Mobile Safari (iOS) Compatibility
if (typeof window !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent) && typeof (window as any).TouchEvent === 'undefined') {
  try {
    (window as any).TouchEvent = class TouchEvent { };
  } catch (e) {
    console.warn('[Shim] Failed to shim TouchEvent:', e);
  }
}
import 'mobile-drag-drop/default.css';

import { PageActionProvider } from './contexts/PageActionContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { BoardDataProvider } from './contexts/BoardDataContext';
import { ModalProvider } from './contexts/ModalContext';
import { LoadingProvider } from './contexts/LoadingContext';
import { InstallPromptProvider } from './contexts/InstallPromptContext';
import { GlobalPlayerProvider } from './contexts/GlobalPlayerContext';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import {
  isTempoToolItemHidden,
  useTempoToolVisibilitySettings,
} from './hooks/useTempoToolVisibilitySettings';

import App from './App.tsx'
import GlobalErrorBoundary from './components/GlobalErrorBoundary';
import MobileLogViewer from './components/MobileLogViewer';
import { ModalRegistry } from './components/ModalRegistry';
import { initGAWithEngagement } from './lib/analytics';
import LocalLoading from './components/LocalLoading';

// Pages - HomePage stays static for instant first paint
import HomePageV2 from './pages/v2/Page';

const LegacyV2Redirect = () => {
  const location = useLocation();
  return <Navigate to={`/${location.search}${location.hash}`} replace />;
};

// Lazy Loaded Pages
// chunk 로드 실패(배포 후 old hash 404)는 위의 vite:preloadError 핸들러가 처리
const SocialPage = lazy(() => import('./pages/social/page'));
const SocialCalendarPage = lazy(() => import('./pages/social/calendar/page'));
const SocialClubsPage = lazy(() => import('./pages/social/clubs/page'));
const SocialSwingBarsPage = lazy(() => import('./pages/social/swing-bars/page'));
const PracticePage = lazy(() => import('./pages/practice/page'));
const BoardPage = lazy(() => import('./pages/board/page'));
const ShoppingPage = lazy(() => import('./pages/shopping/page'));
const GuidePage = lazy(() => import('./pages/guide/page'));
const PrivacyPage = lazy(() => import('./pages/privacy/page'));
const BillboardPage = lazy(() => import('./pages/billboard/page'));
const BillboardPreviewPage = lazy(() => import('./pages/billboard/preview/page'));
const BillboardCatalogPage = lazy(() => import('./pages/billboard/preview/CatalogPage'));
const CalendarPage = lazy(() => import('./pages/calendar/page'));
const EventsInfoPage = lazy(() => import('./pages/events/page'));
const OneDayRecruitPage = lazy(() => import('./pages/recruits/OneDayRecruitPage'));
const BenefitEventsPage = lazy(() => import('./pages/benefit-events/BenefitEventsPage'));
const MyActivitiesPage = lazy(() => import('./pages/user/MyActivitiesPage'));
const ArchiveLayout = lazy(() => import('./layouts/ArchiveLayout'));
const LearningPage = lazy(() => import('./pages/learning/Page'));
const LearningDetailPage = lazy(() => import('./pages/learning/detail/Page'));
const HistoryTimelinePage = lazy(() => import('./pages/history/HistoryTimelinePage'));
const KakaoCallbackPage = lazy(() => import('./pages/auth/kakao-callback/page'));
const SiteMapPage = lazy(() => import('./pages/sitemap/SiteMapPage'));
const MainV2TestPage = lazy(() => import('./pages/test/MainV2TestPage'));
const HomeMenuHubTestPage = lazy(() => import('./pages/test/HomeMenuHubTestPage'));
const SurveyTestPage = lazy(() => import('./pages/test/SurveyTestPage'));
const LocalDbTestPage = lazy(() => import('./pages/test/LocalDbTestPage'));
const AdminPushTestPage = lazy(() => import('./components/admin/AdminPushTest').then(m => ({ default: m.AdminPushTest })));
const NotificationPreviewPage = lazy(() => import('./pages/admin/NotificationPreviewPage'));
const ForumPage = lazy(() => import('./pages/forum/ForumPage'));
const MediaArchivePage = lazy(() => import('./pages/forum/media/MediaArchivePage'));
const BpmTapperPage = lazy(() => import('./pages/bpm-tapper/BpmTapperPage'));
const MetronomePage = lazy(() => import('./pages/metronome/MetronomePage'));
const TempoToolPage = lazy(() => import('./pages/tempo-tool/TempoToolPage'));
const GrooveLabPage = lazy(() => import('./pages/groove-lab/GrooveLabPage'));
const KioskEntryRoute = lazy(() => import('./pages/kiosk/KioskEntryRoute'));
const EventIngestorV2Page = lazy(() => import('./pages/admin/v2/EventIngestorV2'));
const AdminUiSamplesPage = lazy(() => import('./pages/admin/ui/AdminUiSamplesPage'));
const Cafe24EventsAdminPage = lazy(() => import('./pages/admin/Cafe24EventsAdminPage'));
const FreeBoardGuidePage = lazy(() => import('./pages/admin/ui/FreeBoardGuidePage'));
const CalendarGuidePage = lazy(() => import('./pages/admin/ui/CalendarGuidePage'));
const V2MainAdGuidePage = lazy(() => import('./pages/admin/ui/V2MainAdGuidePage'));
const DanceExpansionGuidePage = lazy(() => import('./pages/admin/ui/DanceExpansionGuidePage'));
const WebzineViewer = lazy(() => import('./pages/webzine/WebzineViewer'));
const AdminWebzineList = lazy(() => import('./pages/admin/webzine/AdminWebzineList'));
const WebzineEditor = lazy(() => import('./pages/admin/webzine/WebzineEditor'));
const LinksPage = lazy(() => import('./pages/links/Page'));
const PlacesPage = lazy(() => import('./pages/places/page'));
const SwingFloorCouncilPage = lazy(() => import('./pages/swing-floor-council/page'));
const ExternalEventApiGuidePage = lazy(() => import('./pages/external-api/ExternalEventApiGuidePage'));

const BillboardFallback = () => (
  <div className="full-screen-fallback">
    <LocalLoading message="로딩 중..." />
  </div>
);

function MenuVisibilityGate({ itemId, children }: { itemId: string; children: ReactNode }) {
  const { isAdmin, isAuthCheckComplete } = useAuth();
  const {
    settings: menuVisibilitySettings,
    isLoading: isMenuVisibilityLoading,
  } = useTempoToolVisibilitySettings();

  if (!isAdmin) {
    if (!isAuthCheckComplete || isMenuVisibilityLoading) return null;
    if (isTempoToolItemHidden(menuVisibilitySettings, itemId)) return <Navigate to="/" replace />;
  }

  // After the visibility check, only the page should suspend, keeping the open menu usable.
  return <Suspense fallback={<LocalLoading message="로딩 중..." />}>{children}</Suspense>;
}

const router = createBrowserRouter([
  {
    path: "/billboard/:userId",
    element: (
      <Suspense fallback={<BillboardFallback />}>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <BillboardPage />
          </QueryClientProvider>
        </ThemeProvider>
      </Suspense>
    ),
  },
  {
    path: "/billboard/:userId/preview",
    element: (
      <Suspense fallback={<BillboardFallback />}>
        <ThemeProvider>
          <AuthProvider>
            <PageActionProvider>
              <QueryClientProvider client={queryClient}>
                <BoardDataProvider>
                  <ModalProvider>
                    <GlobalPlayerProvider>
                      <BillboardPreviewPage />
                    </GlobalPlayerProvider>
                  </ModalProvider>
                </BoardDataProvider>
              </QueryClientProvider>
            </PageActionProvider>
          </AuthProvider>
        </ThemeProvider>
      </Suspense>
    ),
  },
  {
    path: "/billboard/:userId/preview/catalog",
    element: (
      <Suspense fallback={<BillboardFallback />}>
        <ThemeProvider>
          <AuthProvider>
            <PageActionProvider>
              <QueryClientProvider client={queryClient}>
                <BoardDataProvider>
                  <ModalProvider>
                    <GlobalPlayerProvider>
                      <BillboardCatalogPage />
                    </GlobalPlayerProvider>
                  </ModalProvider>
                </BoardDataProvider>
              </QueryClientProvider>
            </PageActionProvider>
          </AuthProvider>
        </ThemeProvider>
      </Suspense>
    ),
  },
  {
    path: "/test/local-db",
    element: (
      <Suspense fallback={<BillboardFallback />}>
        <ThemeProvider>
          <LocalDbTestPage />
        </ThemeProvider>
      </Suspense>
    ),
  },
  {
    path: "/external-event-api",
    element: (
      <Suspense fallback={<BillboardFallback />}>
        <ThemeProvider>
          <AuthProvider>
            <ModalProvider>
              <GlobalErrorBoundary>
                <ExternalEventApiGuidePage />
                <ModalRegistry />
              </GlobalErrorBoundary>
            </ModalProvider>
          </AuthProvider>
        </ThemeProvider>
      </Suspense>
    ),
  },
  {
    path: "/",
    element: (
      <ThemeProvider>
        <AuthProvider>
          <PageActionProvider>
            <BoardDataProvider>
              <ModalProvider>
                <LoadingProvider>
                  <GlobalErrorBoundary>
                    <App />
                    <ModalRegistry />
                  </GlobalErrorBoundary>
                  <MobileLogViewer />
                </LoadingProvider>
              </ModalProvider>
            </BoardDataProvider>
          </PageActionProvider>
        </AuthProvider>
      </ThemeProvider>
    ),
    children: [
      { path: "/", element: <HomePageV2 /> },
      { path: "/kiosk", element: <KioskEntryRoute /> },
      { path: "/v2", element: <LegacyV2Redirect /> },
      // { path: "/v2/events/:id", element: <EventDetailPage /> }, // Disabled
      { path: "/calendar", element: <MenuVisibilityGate itemId="calendar"><CalendarPage /></MenuVisibilityGate> },
      { path: "/events", element: <MenuVisibilityGate itemId="events"><EventsInfoPage /></MenuVisibilityGate> },
      { path: "/oneday-recruits", element: <OneDayRecruitPage /> },
      { path: "/benefit-events", element: <BenefitEventsPage /> },
      { path: "/social", element: <SocialPage /> },
      { path: "/social/calendar", element: <SocialCalendarPage /> },
      { path: "/social/clubs", element: <SocialClubsPage /> },
      { path: "/social/swing-bars", element: <SocialSwingBarsPage /> },
      { path: "/practice", element: <PracticePage /> },
      { path: "/shopping", element: <MenuVisibilityGate itemId="shopping"><ShoppingPage /></MenuVisibilityGate> },
      { path: "/guide", element: <MenuVisibilityGate itemId="guide"><GuidePage /></MenuVisibilityGate> },
      { path: "/privacy", element: <PrivacyPage /> },
      { path: "/board/*", element: <MenuVisibilityGate itemId="board"><BoardPage /></MenuVisibilityGate> },
      { path: "/forum", element: <ForumPage /> },
      { path: "/forum/media", element: <MenuVisibilityGate itemId="forum-media"><MediaArchivePage /></MenuVisibilityGate> },
      { path: "/forum/media/share", element: <MenuVisibilityGate itemId="forum-media"><MediaArchivePage /></MenuVisibilityGate> },
      { path: "/bpm-tapper", element: <MenuVisibilityGate itemId="bpm-tapper"><BpmTapperPage /></MenuVisibilityGate> },
      { path: "/metronome", element: <MenuVisibilityGate itemId="metronome"><MetronomePage /></MenuVisibilityGate> },
      { path: "/tempo-tool", element: <MenuVisibilityGate itemId="tempo-tool"><TempoToolPage /></MenuVisibilityGate> },
      { path: "/groove-lab", element: <GrooveLabPage /> },
      { path: "/my-activities", element: <MyActivitiesPage /> },
      { path: "/auth/kakao-callback", element: <KakaoCallbackPage /> },
      { path: "/map", element: <SiteMapPage /> },
      { path: "/admin/push-test", element: <Suspense fallback={null}><AdminPushTestPage /></Suspense> },
      { path: "/admin/notification-preview", element: <Suspense fallback={null}><NotificationPreviewPage /></Suspense> },
      { path: "/admin/cafe24-events", element: <Suspense fallback={null}><Cafe24EventsAdminPage /></Suspense> },
      { path: "/admin/ingestor", element: <Navigate to="/admin/v2/ingestor" replace /> },
      { path: "/admin/v2/ingestor", element: <Suspense fallback={null}><EventIngestorV2Page /></Suspense> },
      { path: "/admin/ui", element: <Suspense fallback={null}><AdminUiSamplesPage /></Suspense> },
      { path: "/admin/ui/samples", element: <Suspense fallback={null}><AdminUiSamplesPage /></Suspense> },
      { path: "/admin/ui/free-board-guide", element: <Suspense fallback={null}><FreeBoardGuidePage /></Suspense> },
      { path: "/admin/ui/calendar-guide", element: <Suspense fallback={null}><CalendarGuidePage /></Suspense> },
      { path: "/admin/ui/v2-main-ad-guide", element: <Suspense fallback={null}><V2MainAdGuidePage /></Suspense> },
      { path: "/admin/ui/dance-expansion-guide", element: <Suspense fallback={null}><DanceExpansionGuidePage /></Suspense> },
      { path: "/links", element: <MenuVisibilityGate itemId="forum-links"><LinksPage /></MenuVisibilityGate> },
      { path: "/places", element: <MenuVisibilityGate itemId="places"><PlacesPage /></MenuVisibilityGate> },
      { path: "/swing-floor-council", element: <SwingFloorCouncilPage /> },
      // Webzine Routes
      { path: "/webzine/:id", element: <WebzineViewer /> },
      { path: "/admin/webzine", element: <AdminWebzineList /> },
      { path: "/admin/webzine/new", element: <WebzineEditor /> },
      { path: "/admin/webzine/edit/:id", element: <WebzineEditor /> },

      // 댄스 라이브러리 (Archive) Routes - MobileShell 내부에 중첩
      {
        path: "test/main-v2",
        element: <MainV2TestPage />,
      },
      {
        path: "test/home-menu-hub",
        element: <HomeMenuHubTestPage />,
      },
      {
        path: "main-v2-test",
        element: <MainV2TestPage />,
      },
      {
        path: "home-menu-hub-test",
        element: <HomeMenuHubTestPage />,
      },
      {
        path: "test/survey",
        element: <SurveyTestPage />,
      },
      {
        element: <ArchiveLayout />,
        children: [
          { path: "/learning", element: <LearningPage /> },
          { path: "/learning/:id", element: <LearningDetailPage /> },
          { path: "/history", element: <HistoryTimelinePage /> },
        ]
      }
    ]
  }
], {
  future: {
    v7_startTransition: true,
    v7_relativeSplatPath: true,
    v7_fetcherPersist: true,
    v7_normalizeFormMethod: true,
    v7_partialHydration: true,
    v7_skipActionErrorRevalidation: true,
  }
});

function RootApp() {
  useEffect(() => {
    // React 렌더링 완료 후 body 표시
    document.body.classList.add('loaded');

    // Google Analytics 초기화 (사용자 참여 기반)
    initGAWithEngagement();

    // 📱 Mobile PWA Orientation Lock
    const lockMobileOrientation = async () => {
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

      if (isMobile && isPWAMode()) {
        document.body.classList.add('mobile-pwa');

        if ('orientation' in screen && 'lock' in screen.orientation) {
          try {
            await (screen.orientation as any).lock('portrait');
          } catch (e) {
            if (BOOT_DEBUG) console.debug('Rotation lock failed:', e);
          }
        }
      }
    };
    lockMobileOrientation();

    // 🚀 Global Error Handler (Previous: handleChunkError)
    // 모바일 디버깅을 위해 에러 필터링을 완화하고 화면에 직접 출력
    const handleGlobalError = (event: ErrorEvent | PromiseRejectionEvent) => {
      // 🛡️ Safety Net (spinner-off timeout)
      const urlParams = new URLSearchParams(window.location.search);
      const hash = window.location.hash;
      const hasAuthParams = urlParams.has('code') || urlParams.has('error') || hash.includes('access_token=') || hash.includes('refresh_token=');

      // [Optimization] 일반 진입 시 5초, 인증 콜백 시 12초로 단축하여 사용자 대기 시간 감소
      const safetyTimeoutMillis = hasAuthParams ? 12000 : 5000;

      const error = 'reason' in event ? event.reason : event.error;
      const message = error?.message || error?.toString?.() || 'Unknown Error';
      const stack = error?.stack || '';

      // 불필요한 노이즈 무시
      if (message.includes('ResizeObserver loop') || message.includes('Script error')) {
        return;
      }

      // 배포 후 구버전 청크 로드 실패 → 에러창 없이 조용히 새로고침
      const isChunkError =
        message.includes('Failed to fetch dynamically imported module') ||
        message.includes('Importing a module script failed') ||
        message.includes('Loading chunk') ||
        message.includes('dynamically imported module') ||
        message.includes('fetch dynamically imported') ||
        stack.includes('dynamically imported module') ||
        stack.includes('ChunkLoadError');
      if (isChunkError) {
        console.warn('📦 Chunk/Fetch load failed (likely new deployment), reloading silently...');
        logReloadDiagnostic({
          reason: 'global_chunk_or_fetch_error',
          phase: 'execute',
          trigger: 'global-error-handler',
          message,
          stack,
          extra: {
            eventType: event.type,
            hasAuthParams,
            safetyTimeoutMillis,
          },
        }, { beacon: true });
        window.location.reload();
        return;
      }

      // Android Chrome은 백그라운드 복귀 직후 navigator.onLine=true여도
      // 네트워크 스택이 아직 준비되지 않아 fetch가 잠깐 실패할 수 있다.
      // 저장소 버전 경합도 서버 알림함 fallback이 가능하므로 전체 앱을 가리지 않는다.
      if (isNonFatalClientRuntimeError(message, stack)) {
        event.preventDefault();
        console.warn('[RuntimeRecovery] Non-fatal client error suppressed:', { message, stack });
        return;
      }

      console.warn('⚠️ Global Error Caught:', { message, stack });

      // 이미 에러 화면이 떠있다면 중복 렌더링 방지
      if (document.getElementById('crash-fallback-overlay')) return;

      const escapeHtml = (value: string) => value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');

      const overlay = document.createElement('div');
      const clientLogText = (window as any).__RHYTHMJOY_GET_LOG_TEXT__?.() || '';
      overlay.id = 'crash-fallback-overlay';
      overlay.innerHTML = `
        <div class="crash-fallback-container" style="
          position: fixed; top: 0; left: 0; width: 100%; height: 100%;
          background: #000; z-index: 2147483647; padding: 20px;
          display: flex; flex-direction: column; justify-content: center; align-items: center;
          color: #fff; font-family: sans-serif; text-align: center;
          overflow-y: auto; box-sizing: border-box;
        ">
          <h2 class="crash-fallback-title" style="color: #ef4444; margin-bottom: 20px;">오류가 발생했습니다</h2>
          <p class="crash-fallback-desc" style="margin-bottom: 20px;">앱을 실행하는 도중 예기치 못한 문제가 발생했습니다.</p>
          
          <div id="crash-error-log" class="crash-error-code" style="
            font-size: 11px; color: #a1a1aa; background: #18181b; 
            padding: 15px; border-radius: 8px; margin: 10px 0; width: 100%; 
            overflow-x: auto; white-space: pre-wrap; text-align: left;
            border: 1px solid #333; max-height: 300px;
          ">
            <strong>Error:</strong> ${escapeHtml(message)}<br/><br/>
            <strong>UA:</strong> ${escapeHtml(navigator.userAgent)}<br/><br/>
            <strong>Stack:</strong><br/>${escapeHtml(stack)}<br/><br/>
            <strong>Client Logs:</strong><br/>${escapeHtml(clientLogText)}
          </div>

          <div style="display: flex; gap: 10px; margin-top: 20px;">
            <button onclick="navigator.clipboard && navigator.clipboard.writeText(document.getElementById('crash-error-log').innerText)" 
              class="crash-fallback-btn" style="
              padding: 12px 18px; background: #16a34a; color: white; border: none; 
              border-radius: 8px; font-weight: bold; font-size: 14px;
            ">
              로그 복사
            </button>
            <button id="crash-reset-app" type="button"
              class="crash-fallback-btn" style="
              padding: 12px 24px; background: #2563eb; color: white; border: none; 
              border-radius: 8px; font-weight: bold; font-size: 14px;
            ">
              앱 초기화 및 재시작
            </button>
            <button onclick="document.getElementById('crash-fallback-overlay').remove();" 
              class="crash-fallback-btn" style="
              padding: 12px 24px; background: #3f3f46; color: white; border: none; 
              border-radius: 8px; font-weight: bold; font-size: 14px;
            ">
              닫기 (무시)
            </button>
          </div>
          
          <p class="crash-footer" style="margin-top: 30px; font-size: 12px; color: #52525b;">
            화면 캡처 후 관리자에게 문의해주시면 해결에 도움이 됩니다.
          </p>
        </div>
      `;
      document.body.appendChild(overlay);
      const resetButton = overlay.querySelector<HTMLButtonElement>('#crash-reset-app');
      resetButton?.addEventListener('click', () => {
        resetButton.disabled = true;
        resetButton.textContent = '초기화 중...';
        void resetAppRuntimeAndRestart();
      });
    };

    window.addEventListener('error', handleGlobalError);
    window.addEventListener('unhandledrejection', handleGlobalError);

    return () => {
      window.removeEventListener('error', handleGlobalError);
      window.removeEventListener('unhandledrejection', handleGlobalError);
    };
  }, []);

  authLogger.log('[Main] 🏗️ Rendering RootApp...');

  return (
    <InstallPromptProvider>
      <RouterProvider router={router} />
    </InstallPromptProvider>
  );
}

// Polyfill 초기화 (아이폰 등 모바일에서 드래그 동작 지원)
// [Definitive Fix] Only activate if the device actually supports Touch events natively.
// This prevents the polyfill from intercepting mouse clicks on Mac Chrome/Safari.
if (typeof window !== 'undefined' && 'ontouchstart' in window && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
  try {
    polyfill({
      dragImageCenterOnTouch: true,
      iterationInterval: 16,
      tryFindDraggableTarget: findMobileDragTarget,
      dragImageTranslateOverride: scrollBehaviourDragImageTranslateOverride
    });
  } catch (error) {
    console.warn('[mobile-drag-drop] Polyfill initialization failed:', error);
  }
}

if (BOOT_DEBUG) console.debug('[Main] Executing createRoot...');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootApp />
  </StrictMode>
);
