import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Compass,
  GraduationCap,
  LayoutDashboard,
  Play,
  Search,
  Settings,
  Sliders,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { UiSyncPayload } from '../../lib/types';
import {
  getBootstrapState,
  openQuickDict,
  subscribeControlCenterNav,
  subscribeStateSync,
  triggerReviewNow,
} from '../../lib/ipc';
import { OverviewPage } from './OverviewPage';
import { LibraryPage } from './LibraryPage';
import { PracticePage } from './PracticePage';
import { OverlayStudioPage } from './OverlayStudioPage';
import { SettingsPage } from './SettingsPage';
import { PlacementModal } from './PlacementModal';
import { OnboardingWizard } from './OnboardingWizard';

export type ControlCenterTab =
  | 'setup'
  | 'overview'
  | 'library'
  | 'practice'
  | 'studio'
  | 'settings';

const NAV_ITEMS: Array<{
  id: Exclude<ControlCenterTab, 'setup'>;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', subtitle: 'Tiến độ & Chế độ học', icon: LayoutDashboard },
  { id: 'library', label: 'Vocabulary Library', subtitle: 'Kho 4,197 từ & cụm từ', icon: BookOpen },
  { id: 'practice', label: 'Practice Mode', subtitle: 'Luyện tập 7 dạng bài', icon: GraduationCap },
  { id: 'studio', label: 'Overlay Studio', subtitle: '20 khung Studio & Màn phụ', icon: Sliders },
  { id: 'settings', label: 'Settings', subtitle: 'Audio, Sao lưu & Hệ thống', icon: Settings },
];

function parseInitialTab(): ControlCenterTab {
  if (typeof window === 'undefined') return 'overview';
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param && ['setup', 'overview', 'library', 'practice', 'studio', 'settings'].includes(param)) {
    return param as ControlCenterTab;
  }
  return 'overview';
}

function parseInitialPlacementOpen(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('placement') === '1';
}

export const ControlCenterApp: React.FC = () => {
  const [tab, setTab] = useState<ControlCenterTab>(parseInitialTab);
  const [syncState, setSyncState] = useState<UiSyncPayload | null>(null);
  const [showPlacement, setShowPlacement] = useState<boolean>(parseInitialPlacementOpen);

  useEffect(() => {
    let active = true;
    let unlistenSync: (() => void) | null = null;
    let unlistenNav: (() => void) | null = null;

    void (async () => {
      try {
        const init = await getBootstrapState();
        if (!active) return;
        setSyncState(init);

        const u1 = await subscribeStateSync((next) => {
          if (active) setSyncState(next);
        });
        if (!active) {
          u1();
          return;
        }
        unlistenSync = u1;

        const u2 = await subscribeControlCenterNav((target) => {
          if (!active) return;
          if (target.includes('placement=1')) {
            setTab('overview');
            setShowPlacement(true);
            return;
          }
          if (['setup', 'overview', 'library', 'practice', 'studio', 'settings'].includes(target)) {
            setTab(target as ControlCenterTab);
          }
        });
        if (!active) {
          u2();
          return;
        }
        unlistenNav = u2;
      } catch (err) {
        console.error('Failed to initialize Control Center:', err);
      }
    })();

    return () => {
      active = false;
      if (unlistenSync) unlistenSync();
      if (unlistenNav) unlistenNav();
    };
  }, []);

  if (!syncState) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#0b0d14] text-slate-400 text-sm">
        Đang tải IELTS Flow Control Center...
      </div>
    );
  }

  // Full-window Initial Setup Wizard (opens first on startup until completed, or anytime via Tray / Sidebar!)
  if (tab === 'setup') {
    return (
      <OnboardingWizard
        syncState={syncState}
        onFinishAndOpenControlCenter={(openPlacement) => {
          setTab('overview');
          if (openPlacement) {
            setShowPlacement(true);
          }
        }}
      />
    );
  }

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[#0b0d14] text-slate-100 select-none">
      {/* Left Navigation Sidebar */}
      <aside className="w-[236px] shrink-0 border-r border-white/[0.07] bg-[#0e111b] flex flex-col justify-between p-4">
        <div className="flex flex-col gap-5">
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-1.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-sky-400 flex items-center justify-center shadow-lg shadow-indigo-500/25">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-[14px] font-semibold tracking-tight text-white">
                IELTS Flow
              </div>
              <div className="text-[10.5px] text-slate-400">
                Ambient Vocabulary
              </div>
            </div>
          </div>

          {/* Nav Links */}
          <nav className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer ${
                    isActive
                      ? 'bg-indigo-500/18 border border-indigo-400/35 text-white shadow-sm'
                      : 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-indigo-300' : 'text-slate-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium leading-tight truncate">
                      {item.label}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Status & Quick Trigger */}
        <div className="flex flex-col gap-2.5 pt-4 border-t border-white/[0.06]">
          <div className="px-2.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06] text-[11px]">
            <div className="flex items-center justify-between text-slate-400">
              <span>Kho hiện tại</span>
              <span className="font-mono-num text-slate-200 font-medium">
                {syncState.learningSummary.totalDeckSize.toLocaleString()} mục
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400 mt-1">
              <span>Đến hạn ôn</span>
              <span className="font-mono-num text-amber-300 font-medium">
                {syncState.learningSummary.dueReviewsCount}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void openQuickDict()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 text-[12px] font-medium transition-colors cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-sky-300" />
            <span>
              {syncState.settings.hotkeyQuickDict
                ? `Tra từ nhanh (${syncState.settings.hotkeyQuickDict})`
                : 'Tra từ nhanh Offline'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTab('setup')}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/14 hover:bg-emerald-500/24 border border-emerald-400/35 text-emerald-100 text-[12px] font-medium transition-colors cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5 text-emerald-300" />
            <span>Thiết lập màn hình & Khung</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPlacement(true)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-slate-300 text-[12px] font-medium transition-colors cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5 text-emerald-300" />
            <span>Placement Test</span>
          </button>

          <button
            type="button"
            onClick={() => void triggerReviewNow()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-500/22 hover:bg-indigo-500/32 border border-indigo-400/40 text-indigo-100 text-[12px] font-medium transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Bật thẻ Review ngay</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className="flex-1 min-w-0 overflow-y-auto px-7 py-6">
        <div className="max-w-[1040px] mx-auto">
          {tab === 'overview' && (
            <OverviewPage
              syncState={syncState}
              onNavigate={setTab}
              onOpenPlacement={() => setShowPlacement(true)}
            />
          )}
          {tab === 'library' && <LibraryPage syncState={syncState} />}
          {tab === 'practice' && <PracticePage />}
          {tab === 'studio' && <OverlayStudioPage syncState={syncState} />}
          {tab === 'settings' && <SettingsPage syncState={syncState} />}
        </div>
      </main>

      {showPlacement && <PlacementModal onClose={() => setShowPlacement(false)} />}
    </div>
  );
};
