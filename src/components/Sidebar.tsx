import React, { useState } from 'react';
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

  const startRename = (e: React.MouseEvent, session: ChatSession) => {
    e.stopPropagation();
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
                  className={`group relative flex items-center rounded-lg transition-colors ${
                    isActive ? 'bg-white/[0.07] text-zinc-100' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                  }`}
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
                            onDeleteSession(session.id);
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
    </>
  );
};
