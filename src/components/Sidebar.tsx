import React, { useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  LogIn,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Plus,
  Settings,
  Trash2,
  X,
  Zap,
  Loader2,
  Check,
} from 'lucide-react';
import { ChatSession } from '../types/opencode';
import { AnimatedDrawer } from './MotionSystem';

interface SidebarProps {
  isOpenDesktop: boolean;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onToggleDesktop: () => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (sessionId: string) => void;
  onNewSession: () => void;
  onRenameSession: (sessionId: string, newTitle: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onOpenSettings: (tab?: 'providers' | 'extensions' | 'preferences') => void;
  onOpenBackgroundTasks: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  language?: 'tr' | 'en';
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpenDesktop,
  isOpenMobile,
  onCloseMobile,
  onToggleDesktop,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onDeleteSession,
  onOpenSettings,
  onOpenBackgroundTasks,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  language = 'tr',
}) => {
  const isEn = language === 'en';
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [actionMenuSession, setActionMenuSession] = useState<ChatSession | null>(null);
  const [deleteConfirmSession, setDeleteConfirmSession] = useState<ChatSession | null>(null);

  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressTriggeredRef = useRef<boolean>(false);
  const touchStartCoordsRef = useRef<{ x: number; y: number } | null>(null);

  const handleTouchStart = (session: ChatSession, e: React.TouchEvent) => {
    const touch = e.touches[0];
    touchStartCoordsRef.current = { x: touch.clientX, y: touch.clientY };
    isLongPressTriggeredRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      isLongPressTriggeredRef.current = true;
      setActionMenuSession(session);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(40);
        } catch {
          // ignore
        }
      }
    }, 450);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStartCoordsRef.current) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - touchStartCoordsRef.current.x);
    const dy = Math.abs(touch.clientY - touchStartCoordsRef.current.y);
    if (dx > 10 || dy > 10) {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }
  };

  const handleTouchEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchStartCoordsRef.current = null;
  };

  const handleContextMenu = (session: ChatSession, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setActionMenuSession(session);
  };

  const startRename = (e: React.MouseEvent | null, session: ChatSession) => {
    e?.stopPropagation();
    setEditingId(session.id);
    setEditValue(session.title);
  };

  const commitRename = (sessionId: string) => {
    const trimmed = editValue.trim();
    if (trimmed) {
      onRenameSession(sessionId, trimmed);
    }
    setEditingId(null);
  };

  const sidebarContent = (
    <div
      className="flex h-full w-[260px] flex-col border-r select-none"
      style={{
        backgroundColor: 'var(--oc-bg-sidebar)',
        borderColor: 'var(--oc-border)',
        color: 'var(--oc-text-primary)',
      }}
    >
      {/* Top Bar Controls */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleDesktop}
            className="hidden md:flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/5 hover:text-zinc-200 transition-colors"
            title="Kenar çubuğunu daralt"
            aria-label="Kenar çubuğunu daralt"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-white/5 hover:text-zinc-200 disabled:opacity-30 transition-colors"
            title="Geri"
            aria-label="Geri"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-white/5 hover:text-zinc-200 disabled:opacity-30 transition-colors"
            title="İleri"
            aria-label="İleri"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="flex md:hidden h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-white/5"
          aria-label="Menüyü kapat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Sidebar Actions */}
      <div className="space-y-1 px-2.5 pt-1 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewSession();
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-[13px] font-medium transition-colors hover:bg-white/[0.04]"
          style={{
            backgroundColor: 'var(--oc-bg-elevated)',
            borderColor: 'var(--oc-border-strong)',
          }}
        >
          <Plus className="h-3.5 w-3.5 text-zinc-300 shrink-0" />
          <span className="whitespace-nowrap">{isEn ? 'New session' : 'Yeni oturum'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenBackgroundTasks();
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 transition-colors"
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span className="whitespace-nowrap">{isEn ? 'Background' : 'Arka plan'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenSettings('providers');
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 transition-colors"
        >
          <LogIn className="h-3.5 w-3.5 shrink-0" />
          <span className="whitespace-nowrap">{isEn ? 'Sign in' : 'Oturum aç'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenSettings('extensions');
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 transition-colors"
        >
          <Zap className="h-3.5 w-3.5 shrink-0" />
          <span className="whitespace-nowrap">{isEn ? 'Automations' : 'Otomasyonlar'}</span>
        </button>
      </div>

      {/* Recent Sessions List ("Son") */}
      <div className="flex-1 overflow-y-auto px-2.5 pt-2">
        <div className="px-2 pb-2 text-[11px] font-medium text-zinc-500">{isEn ? 'Recent' : 'Son'}</div>
        {sessions.length === 0 ? (
          <div className="px-2 py-3 text-xs text-zinc-600">{isEn ? 'No sessions yet.' : 'Henüz oturum yok.'}</div>
        ) : (
          <div className="space-y-0.5">
            {sessions.map((session) => {
              const isActive = session.id === activeSessionId;
              const isEditing = editingId === session.id;

              return (
                <div
                  key={session.id}
                  onTouchStart={(e) => handleTouchStart(session, e)}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                  onTouchCancel={handleTouchEnd}
                  onContextMenu={(e) => handleContextMenu(session, e)}
                  className={`group relative flex items-center rounded-lg transition-colors select-none ${
                    isActive ? 'bg-white/[0.07] text-zinc-100' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                  }`}
                  style={{ WebkitTouchCallout: 'none' }}
                >
                  {isEditing ? (
                    <div className="flex w-full items-center gap-1 px-2 py-1">
                      <input
                        type="text"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(session.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        autoFocus
                        aria-label="Oturum adını düzenle"
                        className="w-full rounded bg-black/60 px-2 py-1 text-xs text-zinc-100 outline-none border border-zinc-700"
                      />
                      <button
                        type="button"
                        onClick={() => commitRename(session.id)}
                        className="p-1 text-emerald-400 hover:text-emerald-300"
                        aria-label="Kaydet"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (isLongPressTriggeredRef.current) {
                            isLongPressTriggeredRef.current = false;
                            return;
                          }
                          onSelectSession(session.id);
                          onCloseMobile();
                        }}
                        className="flex flex-1 min-w-0 items-center gap-2 px-2.5 py-2 text-left text-[13px]"
                      >
                        {session.isRunning ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-violet-400" />
                        ) : (
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-zinc-800/80 text-[10px] font-semibold text-zinc-400">
                            {session.messages.length > 0 ? 'A' : <MessageSquare className="h-2.5 w-2.5" />}
                          </span>
                        )}
                        <span className="truncate">{session.title}</span>
                      </button>
                      <div className="hidden group-hover:flex items-center gap-0.5 pr-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => startRename(e, session)}
                          className="rounded p-1 text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
                          title="Yeniden adlandır"
                          aria-label={`'${session.title}' oturumunu yeniden adlandır`}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteConfirmSession(session);
                          }}
                          className="rounded p-1 text-zinc-500 hover:bg-red-500/15 hover:text-red-400"
                          title="Sil"
                          aria-label={`'${session.title}' oturumunu sil`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Settings Button */}
      <div className="border-t p-2.5" style={{ borderColor: 'var(--oc-border)' }}>
        <button
          type="button"
          onClick={() => {
            onOpenSettings('preferences');
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100 transition-colors"
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span>{isEn ? 'Settings' : 'Ayarlar'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <aside
        aria-hidden={!isOpenDesktop}
        className={`hidden md:block shrink-0 transition-[width] duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] overflow-hidden ${
          isOpenDesktop ? 'w-[260px]' : 'w-0 pointer-events-none'
        }`}
      >
        <div
          className={`h-full w-[260px] transition-[transform,opacity] duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform ${
            isOpenDesktop ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-4'
          }`}
        >
          {sidebarContent}
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      <AnimatedDrawer
        isOpen={isOpenMobile}
        onClose={onCloseMobile}
        side="left"
        zIndexClass="z-50 md:hidden"
        backdropClassName="bg-black/70 backdrop-blur-[1px]"
        ariaLabel="Oturumlar menüsü"
      >
        {sidebarContent}
      </AnimatedDrawer>

      {/* Long-press Action Menu */}
      {actionMenuSession && (
        <div
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setActionMenuSession(null)}
        >
          <div
            className="w-full max-w-xs rounded-2xl sm:rounded-xl border border-zinc-800 bg-zinc-900/95 p-3 shadow-2xl backdrop-blur-md"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 px-2 pt-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                {isEn ? 'Chat Options' : 'Sohbet Seçenekleri'}
              </p>
              <p className="truncate text-sm font-semibold text-zinc-200">
                {actionMenuSession.title}
              </p>
            </div>

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  const target = actionMenuSession;
                  setActionMenuSession(null);
                  startRename(null, target);
                }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/10 active:bg-white/15"
              >
                <Pencil className="h-4 w-4 text-sky-400 shrink-0" />
                <span>{isEn ? 'Rename' : 'Yeniden Adlandır'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionMenuSession;
                  setActionMenuSession(null);
                  setDeleteConfirmSession(target);
                }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-rose-400 transition-colors hover:bg-rose-500/10 active:bg-rose-500/20"
              >
                <Trash2 className="h-4 w-4 text-rose-500 shrink-0" />
                <span>{isEn ? 'Delete' : 'Sil'}</span>
              </button>
            </div>

            <div className="mt-2 border-t border-zinc-800/80 pt-2">
              <button
                type="button"
                onClick={() => setActionMenuSession(null)}
                className="w-full rounded-lg py-2 text-center text-xs font-medium text-zinc-400 transition-colors hover:bg-white/5 active:bg-white/10 hover:text-zinc-200"
              >
                {isEn ? 'Cancel' : 'İptal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmSession && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-[3px] animate-fade-in"
          onClick={() => setDeleteConfirmSession(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-zinc-100">
                  {isEn ? 'Delete Chat' : 'Sohbeti Sil'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  {isEn ? 'Are you sure? This action cannot be undone.' : 'Emin misiniz? Bu işlem geri alınamaz.'}
                </p>
                <div className="mt-2.5 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-1.5 text-xs text-zinc-300 truncate">
                  {deleteConfirmSession.title}
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmSession(null)}
                className="rounded-lg border border-zinc-700/80 bg-zinc-800/60 px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-700/80 hover:text-white"
              >
                {isEn ? 'Cancel' : 'İptal'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const idToDelete = deleteConfirmSession.id;
                  setDeleteConfirmSession(null);
                  onDeleteSession(idToDelete);
                }}
                className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-rose-500 active:bg-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{isEn ? 'Delete' : 'Sil'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
