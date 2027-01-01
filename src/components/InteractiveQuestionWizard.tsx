import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import {
  UserQuestionAnswer,
  UserQuestionItem,
  UserQuestionRequest,
} from '../types/opencode';

interface InteractiveQuestionWizardProps {
  request: UserQuestionRequest;
  onSubmit: (answers: UserQuestionAnswer[]) => void;
  onDismiss: () => void;
}

/**
 * Multi-step interactive question wizard matching the dark obsidian reference design:
 * - Purple progress dashes (#A855F7 completed/active, #3F3F46 pending) + close X
 * - Numbered option rows (1–5 keyboard selectable) with title, description & square badge
 * - Bottom custom answer input ("Yanıtınızı yazın...") and high-contrast white pill ("İleri" / "Gönder")
 * - Smooth exit animation (opacity: 0, max-height: 0) before unmounting on Submit / Dismiss
 */
export const InteractiveQuestionWizard: React.FC<InteractiveQuestionWizardProps> = ({
  request,
  onSubmit,
  onDismiss,
}) => {
  const questions = request.questions;
  const totalSteps = questions.length;
  const [stepIndex, setStepIndex] = useState(0);
  const [isClosing, setIsClosing] = useState(false);

  // Per-step selected option index (default 0 so the first option is subtly highlighted like the reference)
  const [selectedIndices, setSelectedIndices] = useState<Array<number | null>>(() =>
    questions.map((q) => (q.options.length > 0 ? 0 : null))
  );
  // Per-step custom text overrides option selection when non-empty
  const [customTexts, setCustomTexts] = useState<string[]>(() => questions.map(() => ''));

  const inputRef = useRef<HTMLInputElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const currentQuestion: UserQuestionItem | undefined = questions[stepIndex];
  const currentSelected = selectedIndices[stepIndex] ?? null;
  const currentCustom = customTexts[stepIndex] ?? '';
  const isLastStep = stepIndex >= totalSteps - 1;

  // Reset internal state when a new question request arrives
  useEffect(() => {
    setStepIndex(0);
    setIsClosing(false);
    setSelectedIndices(request.questions.map((q) => (q.options.length > 0 ? 0 : null)));
    setCustomTexts(request.questions.map(() => ''));
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, [request.requestId, request.questions]);

  const finishWithAnimation = (cb: () => void) => {
    if (isClosing) return;
    setIsClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      cb();
    }, 240);
  };

  const selectOption = (optIdx: number) => {
    if (isClosing) return;
    setSelectedIndices((prev) => {
      const next = [...prev];
      next[stepIndex] = optIdx;
      return next;
    });
    setCustomTexts((prev) => {
      if (!prev[stepIndex]) return prev;
      const next = [...prev];
      next[stepIndex] = '';
      return next;
    });
  };

  const setCustomAnswer = (val: string) => {
    if (isClosing) return;
    setCustomTexts((prev) => {
      const next = [...prev];
      next[stepIndex] = val;
      return next;
    });
    if (val.trim().length > 0) {
      setSelectedIndices((prev) => {
        if (prev[stepIndex] === null) return prev;
        const next = [...prev];
        next[stepIndex] = null;
        return next;
      });
    }
  };

  const handleAdvance = () => {
    if (!currentQuestion || isClosing) return;
    const trimmedCustom = currentCustom.trim();
    const hasOption = currentSelected !== null && Boolean(currentQuestion.options[currentSelected]);
    if (!trimmedCustom && !hasOption) return;

    if (!isLastStep) {
      setStepIndex((i) => Math.min(totalSteps - 1, i + 1));
      return;
    }

    const answers: UserQuestionAnswer[] = questions.map((q, idx) => {
      const custom = (customTexts[idx] ?? '').trim();
      if (custom) {
        return { question: q.question, answer: custom, isCustom: true };
      }
      const sel = selectedIndices[idx];
      const opt = sel !== null ? q.options[sel] : q.options[0];
      return {
        question: q.question,
        answer: opt?.label || '',
        description: opt?.description,
        isCustom: false,
      };
    });

    finishWithAnimation(() => onSubmit(answers));
  };

  const handleDismiss = () => {
    finishWithAnimation(onDismiss);
  };

  // Keyboard shortcuts: 1-5 select option, ArrowUp/Down navigate, Enter advance, Esc dismiss
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!currentQuestion || isClosing) return;
      const activeEl = document.activeElement;
      const isTyping = activeEl === inputRef.current;

      if (e.key === 'Escape') {
        e.preventDefault();
        handleDismiss();
        return;
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleAdvance();
        return;
      }

      if (!isTyping && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < currentQuestion.options.length) {
          e.preventDefault();
          selectOption(idx);
        }
        return;
      }

      if (!isTyping && currentQuestion.options.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          const nextIdx =
            currentSelected === null
              ? 0
              : (currentSelected + 1) % currentQuestion.options.length;
          selectOption(nextIdx);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          const nextIdx =
            currentSelected === null
              ? currentQuestion.options.length - 1
              : (currentSelected - 1 + currentQuestion.options.length) %
                currentQuestion.options.length;
          selectOption(nextIdx);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!currentQuestion) return null;

  const canProceed =
    currentCustom.trim().length > 0 ||
    (currentSelected !== null && Boolean(currentQuestion.options[currentSelected]));

  return (
    <div
      className={`shrink-0 overflow-hidden bg-transparent px-3 sm:px-4 transition-[max-height,opacity,transform] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
        isClosing
          ? 'max-h-0 opacity-0 pt-0 pb-0 translate-y-2 scale-[0.985] pointer-events-none'
          : 'max-h-[560px] opacity-100 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] animate-fade-in-up'
      }`}
    >
      <div className="mx-auto w-full max-w-[820px] space-y-2">
        {/* Main Question Card (Liquid Glass + Specular Edge Refraction) */}
        <div
          key={stepIndex}
          className="oc-glass-card rounded-[14px] border p-4 space-y-3 animate-fade-in-up"
        >
          {/* Header: Bold white question title + Step progress dashes + Close X */}
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-[14.5px] font-semibold leading-snug text-[#F4F4F5] min-w-0">
              {currentQuestion.question}
            </h3>
            <div className="flex items-center gap-3 shrink-0 pt-1">
              <div className="flex items-center gap-1.5" aria-label={`Adım ${stepIndex + 1} / ${totalSteps}`}>
                {questions.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      if (idx <= stepIndex) setStepIndex(idx);
                    }}
                    className={`h-[2px] w-4 rounded-full transition-colors duration-200 ${
                      idx <= stepIndex ? 'bg-[#A855F7]' : 'bg-[#3F3F46]'
                    } ${idx < stepIndex ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                    aria-label={`${idx + 1}. soru`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={handleDismiss}
                className="rounded-md p-0.5 text-[#71717A] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors"
                title="Soruları kapat"
                aria-label="Soruları kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Numbered Option Rows */}
          <div className="space-y-1">
            {currentQuestion.options.map((opt, idx) => {
              const isSelected = currentSelected === idx && currentCustom.trim().length === 0;
              return (
                <button
                  key={`${stepIndex}_${idx}_${opt.label}`}
                  type="button"
                  onClick={() => selectOption(idx)}
                  className={`oc-specular-tap group flex w-full items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-left transition-colors duration-150 ${
                    isSelected
                      ? 'border-white/15 bg-white/[0.08]'
                      : 'border-transparent bg-transparent hover:border-white/10 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[13.5px] font-semibold leading-tight text-[#F4F4F5]">
                      {opt.label}
                    </div>
                    {opt.description && (
                      <div className="text-[12.5px] leading-snug text-[#A1A1AA]">
                        {opt.description}
                      </div>
                    )}
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border font-mono text-[11px] font-medium transition-colors ${
                      isSelected
                        ? 'border-[#71717A]/70 bg-[#3F3F46] text-white'
                        : 'border-[#27272A] bg-[#18181B] text-[#71717A] group-hover:text-[#A1A1AA]'
                    }`}
                  >
                    {idx + 1}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Custom Answer Input + High-Contrast White Pill Button ("İleri" / "Gönder") */}
        <div className="oc-liquid-glass flex items-center gap-2 rounded-[14px] border px-3.5 py-2 transition-colors">
          <input
            ref={inputRef}
            type="text"
            value={currentCustom}
            onChange={(e) => setCustomAnswer(e.target.value)}
            placeholder="Yanıtınızı yazın..."
            className="min-w-0 flex-1 bg-transparent text-[13.5px] text-[#F4F4F5] placeholder-[#71717A] focus:outline-none"
          />
          <button
            type="button"
            disabled={!canProceed || isClosing}
            onClick={handleAdvance}
            className={`oc-specular-tap shrink-0 rounded-full px-4 py-1.5 text-[12.5px] font-semibold transition-all ${
              canProceed && !isClosing
                ? 'bg-[#F4F4F5] text-black hover:bg-white'
                : 'bg-[#27272A] text-[#71717A] cursor-not-allowed'
            }`}
          >
            {isLastStep ? 'Gönder' : 'İleri'}
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * Single-line summary ("Sorular 3 yanıtlandı") matching the reference screenshots:
 * - Collapsed at rest; hovering or tapping reveals a small chevron (▾)
 * - Smooth accordion expansion displaying muted gray question text above bold white chosen answer
 * - Shows shimmering "Yanıtınız bekleniyor" while pending or "Çalışıyor" right below while the agent starts working
 */
export const UserQuestionsSummaryRow: React.FC<{
  questions: UserQuestionItem[];
  answers?: UserQuestionAnswer[];
  status: 'pending' | 'answered' | 'dismissed';
  isWorkingBelow?: boolean;
}> = ({ questions, answers = [], status, isWorkingBelow = false }) => {
  const [expanded, setExpanded] = useState(false);

  if (status === 'pending') {
    return (
      <div className="py-0.5 space-y-1 animate-fade-in-up">
        <div className="inline-flex items-center gap-1.5 text-[13px]">
          <span className="font-semibold text-[#F4F4F5]">Sorular</span>
          <span className="text-[#71717A]">{questions.length} bekliyor</span>
        </div>
        <div className="text-[12.5px] font-medium">
          <span className="shimmer-thinking">Yanıtınız bekleniyor</span>
        </div>
      </div>
    );
  }

  if (status === 'dismissed') {
    return (
      <div className="py-0.5 space-y-1 animate-fade-in-up">
        <div className="inline-flex items-center gap-1.5 text-[13px]">
          <span className="font-semibold text-[#A1A1AA]">Sorular</span>
          <span className="text-[#71717A]">kapatıldı</span>
        </div>
        {isWorkingBelow && (
          <div className="text-[12.5px] font-medium">
            <span className="shimmer-thinking">Çalışıyor</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="py-0.5 space-y-1.5 animate-fade-in-up">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="group inline-flex max-w-full items-center gap-1.5 rounded-md py-0.5 text-[13px] transition-colors"
      >
        <span className="font-semibold text-[#F4F4F5]">Sorular</span>
        <span className="text-[#71717A] tabular-nums">{answers.length} yanıtlandı</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-[#71717A] shrink-0 transition-all duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
            expanded
              ? 'opacity-100 rotate-0 text-[#E4E4E7]'
              : 'opacity-0 -rotate-90 group-hover:opacity-100 group-hover:text-[#A1A1AA]'
          }`}
        />
      </button>

      <div
        className={`oc-accordion ${expanded ? 'mt-0.5' : 'mt-0 pointer-events-none'}`}
        data-open={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
      >
        <div className="oc-accordion-inner">
          <div className="space-y-3 py-1 pl-0.5">
            {answers.map((a, idx) => (
              <div key={idx} className="space-y-0.5">
                <div className="text-[12.5px] leading-snug text-[#71717A]">
                  {a.question}
                </div>
                <div className="text-[13.5px] font-semibold leading-snug text-[#F4F4F5]">
                  {a.answer}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {isWorkingBelow && (
        <div className="pt-0.5 text-[12.5px] font-medium">
          <span className="shimmer-thinking">Çalışıyor</span>
        </div>
      )}
    </div>
  );
};
