'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Clock,
  Edit3,
  FileText,
  Lock,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Plus,
} from 'lucide-react';
import {
  countWords,
  MOTION_PRESETS,
  type DurationPresetSec,
  type MotionPreset,
  type ProjectStudioStateDto,
  type ScriptDto,
  type StoryboardDto,
} from '@creatiq/shared';
import { apiRequest } from '@/lib/apiClient';
import { cn } from '@/lib/utils';

interface ScriptStoryboardStudioProps {
  projectId: string;
  durationPresetSec: DurationPresetSec;
  onRefreshParent?: () => Promise<void> | void;
  onDirtyChange?: (dirty: boolean) => void;
}

interface ScriptDraft {
  title: string;
  hook: string;
  body: string;
  cta: string;
  fullNarration: string;
  estimatedDurationSec: number;
}

interface SceneDraft {
  sceneOrder: number;
  narrationText: string;
  visualPrompt: string;
  motionPreset: MotionPreset;
  estimatedDurationSec: number;
}

function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function ScriptStoryboardStudio({
  projectId,
  durationPresetSec,
  onRefreshParent,
  onDirtyChange,
}: ScriptStoryboardStudioProps) {
  const [studio, setStudio] = useState<ProjectStudioStateDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(null);
  const [editingScript, setEditingScript] = useState(false);
  const [scriptDraft, setScriptDraft] = useState<ScriptDraft | null>(null);

  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [editingBoard, setEditingBoard] = useState(false);
  const [scenesDraft, setScenesDraft] = useState<SceneDraft[] | null>(null);

  const [showUnknownRetryModal, setShowUnknownRetryModal] = useState(false);
  const [confirmRetryCharge, setConfirmRetryCharge] = useState(false);

  const [pendingDiscardCallback, setPendingDiscardCallback] = useState<(() => void) | null>(null);

  const isDirty = useMemo(
    () => (editingScript && scriptDraft !== null) || (editingBoard && scenesDraft !== null),
    [editingScript, scriptDraft, editingBoard, scenesDraft],
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const loadStudio = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<ProjectStudioStateDto>(`/api/v1/projects/${projectId}/studio`);
      setStudio(data);
      setSelectedScriptId((prev) => {
        if (prev && data.scripts.some((s) => s.id === prev)) return prev;
        return data.scripts.find((s) => s.isApproved)?.id ?? data.scripts[0]?.id ?? null;
      });
      setSelectedBoardId((prev) => {
        if (prev && data.storyboards.some((b) => b.id === prev)) return prev;
        return (
          data.storyboards.find((b) => b.isApproved)?.id ?? data.storyboards[0]?.id ?? null
        );
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Studio state');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  const guardUnsaved = (action: () => void) => {
    if (isDirty) {
      setPendingDiscardCallback(() => action);
      return;
    }
    action();
  };

  const activeScript: ScriptDto | null = useMemo(() => {
    if (!studio || studio.scripts.length === 0) return null;
    return studio.scripts.find((s) => s.id === selectedScriptId) ?? studio.scripts[0] ?? null;
  }, [studio, selectedScriptId]);

  const approvedScript: ScriptDto | null = useMemo(
    () => studio?.scripts.find((s) => s.isApproved) ?? null,
    [studio],
  );

  const activeBoard: StoryboardDto | null = useMemo(() => {
    if (!studio || studio.storyboards.length === 0) return null;
    return studio.storyboards.find((b) => b.id === selectedBoardId) ?? studio.storyboards[0] ?? null;
  }, [studio, selectedBoardId]);

  const approvedBoard: StoryboardDto | null = useMemo(
    () => studio?.storyboards.find((b) => b.isApproved) ?? null,
    [studio],
  );

  const beginEditScript = (script: ScriptDto) => {
    setScriptDraft({
      title: script.title,
      hook: script.hook,
      body: script.body,
      cta: script.cta,
      fullNarration: script.fullNarration,
      estimatedDurationSec: script.estimatedDurationSec,
    });
    setEditingScript(true);
    setError(null);
    setNotice(null);
  };

  const beginEditBoard = (board: StoryboardDto) => {
    setScenesDraft(
      board.scenes.map((s) => ({
        sceneOrder: s.sceneOrder,
        narrationText: s.narrationText,
        visualPrompt: s.visualPrompt,
        motionPreset: s.motionPreset,
        estimatedDurationSec: s.estimatedDurationSec,
      })),
    );
    setEditingBoard(true);
    setError(null);
    setNotice(null);
  };

  const handleGenerateScript = () => {
    guardUnsaved(async () => {
      setBusyAction('generate-script');
      setError(null);
      setNotice(null);
      try {
        await apiRequest(`/api/v1/projects/${projectId}/studio/generate-script`, {
          method: 'POST',
          headers: { 'Idempotency-Key': makeIdempotencyKey('script') },
          body: JSON.stringify({}),
        });
        setEditingScript(false);
        setScriptDraft(null);
        setNotice(
          'Script generation job queued. Click Refresh Status to check when the enhanced brief & script finish.',
        );
        await loadStudio();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to queue script generation');
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleSaveEditedScript = async () => {
    if (!activeScript || !scriptDraft) return;
    setBusyAction('save-script');
    setError(null);
    setNotice(null);
    try {
      const created = await apiRequest<ScriptDto>(
        `/api/v1/projects/${projectId}/studio/scripts/${activeScript.id}/edit`,
        {
          method: 'PATCH',
          body: JSON.stringify(scriptDraft),
        },
      );
      setEditingScript(false);
      setScriptDraft(null);
      setSelectedScriptId(created.id);
      setNotice(`Saved Script v${created.version} (User Edit). Approve it when ready.`);
      await loadStudio();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save script edit');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApproveScript = (generateStoryboardNow: boolean) => {
    if (!activeScript) return;
    guardUnsaved(async () => {
      setBusyAction(generateStoryboardNow ? 'approve-and-board' : 'approve-script');
      setError(null);
      setNotice(null);
      try {
        await apiRequest(
          `/api/v1/projects/${projectId}/studio/scripts/${activeScript.id}/approve`,
          {
            method: 'POST',
            headers: { 'Idempotency-Key': makeIdempotencyKey('approve-script') },
            body: JSON.stringify({ generateStoryboardNow }),
          },
        );
        setNotice(
          generateStoryboardNow
            ? `Script v${activeScript.version} approved and Storyboard queued. Click Refresh Status to view scenes.`
            : `Script v${activeScript.version} approved and locked.`,
        );
        await loadStudio();
        await onRefreshParent?.();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to approve script');
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleGenerateStoryboard = () => {
    guardUnsaved(async () => {
      setBusyAction('generate-board');
      setError(null);
      setNotice(null);
      try {
        await apiRequest(`/api/v1/projects/${projectId}/studio/generate-storyboard`, {
          method: 'POST',
          headers: { 'Idempotency-Key': makeIdempotencyKey('board') },
          body: JSON.stringify({}),
        });
        setEditingBoard(false);
        setScenesDraft(null);
        setNotice(
          'Storyboard job queued. Click Refresh Status to view generated scenes.',
        );
        await loadStudio();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to generate storyboard');
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleSaveEditedStoryboard = async () => {
    if (!activeBoard || !scenesDraft) return;
    setBusyAction('save-board');
    setError(null);
    setNotice(null);
    try {
      const normalized = scenesDraft.map((s, idx) => ({ ...s, sceneOrder: idx + 1 }));
      const created = await apiRequest<StoryboardDto>(
        `/api/v1/projects/${projectId}/studio/storyboards/${activeBoard.id}/edit`,
        {
          method: 'PATCH',
          body: JSON.stringify({ scenes: normalized }),
        },
      );
      setEditingBoard(false);
      setScenesDraft(null);
      setSelectedBoardId(created.id);
      setNotice(`Saved Storyboard v${created.version} (User Edit). Approve it when ready.`);
      await loadStudio();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save storyboard edit');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApproveStoryboard = () => {
    if (!activeBoard) return;
    guardUnsaved(async () => {
      setBusyAction('approve-board');
      setError(null);
      setNotice(null);
      try {
        await apiRequest<StoryboardDto>(
          `/api/v1/projects/${projectId}/studio/storyboards/${activeBoard.id}/approve`,
          { method: 'POST', body: JSON.stringify({}) },
        );
        setNotice(
          `Storyboard v${activeBoard.version} approved & locked! Pre-production is complete (Phase 3B stop point).`,
        );
        await loadStudio();
        await onRefreshParent?.();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to approve storyboard');
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleConfirmRetryUnknown = async () => {
    if (!studio?.latestJob || !confirmRetryCharge) return;
    setBusyAction('retry-unknown');
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/jobs/${studio.latestJob.id}/retry-unknown`, {
        method: 'POST',
        body: JSON.stringify({ confirmMayChargeAgain: true }),
      });
      setShowUnknownRetryModal(false);
      setConfirmRetryCharge(false);
      setNotice(
        'Retry job queued with explicit user confirmation. Click Refresh Status to check outcome.',
      );
      await loadStudio();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setBusyAction(null);
    }
  };

  const scriptCapReached =
    (studio?.regenerationLimits.scriptGenerationsUsed ?? 0) >=
    (studio?.regenerationLimits.scriptGenerationsMax ?? 3);
  const boardCapReached =
    (studio?.regenerationLimits.storyboardGenerationsUsed ?? 0) >=
    (studio?.regenerationLimits.storyboardGenerationsMax ?? 3);
  const budgetBlocked =
    studio !== null &&
    (!studio.budget.aiGenerationEnabled ||
      studio.budget.userRemainingUsd <= 0.004 ||
      studio.budget.globalRemainingUsd <= 0.004);

  const liveDraftWordCount = scriptDraft ? countWords(scriptDraft.fullNarration) : 0;
  const liveSceneDurationSum = scenesDraft
    ? scenesDraft.reduce((acc, s) => acc + (Number(s.estimatedDurationSec) || 0), 0)
    : 0;

  return (
    <div className="space-y-6 rounded-xl border border-violet-500/25 bg-[#121622] p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-400" />
            <h2 className="text-base font-semibold text-white">
              AI Pre-Production Studio (Brief, Script & Storyboard)
            </h2>
            {approvedBoard && !approvedBoard.isOutdated && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Pre-Production Approved
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Workflow: Brief &rarr; Enhanced Brief &rarr; Script &rarr; Edit/Approve &rarr; Storyboard &rarr; Edit/Approve (Animated stills pre-production; manual Refresh).
          </p>
        </div>

        <button
          type="button"
          onClick={() => guardUnsaved(() => void loadStudio())}
          disabled={loading || busyAction !== null}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#191F2E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#22293D] disabled:opacity-60"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
          Refresh Status
        </button>
      </div>

      {/* Budget, Kill Switch, Limits & Duration Bounds Strip */}
      {studio && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-white/10 bg-[#191F2E] p-3 text-xs">
            <p className="text-slate-400">Daily Budget Remaining ({studio.budget.usageDateIst} IST)</p>
            <p className="mt-1 text-sm font-semibold text-white">
              ${studio.budget.userRemainingUsd.toFixed(4)} / ${studio.budget.userCapUsd.toFixed(2)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Platform left: ${studio.budget.globalRemainingUsd.toFixed(2)} · {studio.budget.textProvider === 'fake' ? 'Fake Test Provider' : studio.budget.textModel}
            </p>
          </div>

          <div className="rounded-lg border border-white/10 bg-[#191F2E] p-3 text-xs">
            <p className="text-slate-400">Project AI Generations</p>
            <p className="mt-1 text-sm font-semibold text-white">
              Scripts: {studio.regenerationLimits.scriptGenerationsUsed}/{studio.regenerationLimits.scriptGenerationsMax} · Storyboards: {studio.regenerationLimits.storyboardGenerationsUsed}/{studio.regenerationLimits.storyboardGenerationsMax}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              User manual edits create new versions without using AI quota
            </p>
          </div>

          <div className="rounded-lg border border-white/10 bg-[#191F2E] p-3 text-xs">
            <p className="text-slate-400">Duration Fit Bounds ({durationPresetSec}s preset)</p>
            <p className="mt-1 text-sm font-semibold text-white">
              {studio.durationBounds.minSec}s – {studio.durationBounds.maxSec}s
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Narration: {studio.durationBounds.minWords}–{studio.durationBounds.maxWords} words
            </p>
          </div>
        </div>
      )}

      {/* Kill Switch & Budget Notices */}
      {studio && !studio.budget.aiGenerationEnabled && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <p className="font-semibold">AI generation is disabled (Kill Switch Active)</p>
            <p className="text-amber-300/80">
              AI generation calls are turned off. You can still review or manually edit existing scripts and storyboards.
            </p>
          </div>
        </div>
      )}

      {studio && studio.budget.aiGenerationEnabled && budgetBlocked && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <p className="font-semibold">Daily AI Spend Cap Reached</p>
            <p className="text-red-300/80">
              New AI generation calls are paused until midnight Asia/Kolkata ({new Date(studio.budget.nextResetAt).toLocaleString()}).
            </p>
          </div>
        </div>
      )}

      {/* Error & Notice Banners */}
      {error && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      {/* Active / Failed / UNKNOWN Job Banner */}
      {studio?.latestJob && studio.latestJob.status === 'UNKNOWN' && (
        <div className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-100">
                Stage {studio.latestJob.currentStage} Timed Out (Outcome UNKNOWN)
              </p>
              <p className="text-amber-200/90">
                {studio.latestJob.errorMessage || 'Provider timed out before responding.'} To protect against duplicate spend, automatic retry is disabled and the reserved cost stays counted toward your daily cap.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmRetryCharge(false);
              setShowUnknownRetryModal(true);
            }}
            className="rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/30"
          >
            Retry Stage (May Charge Again)
          </button>
        </div>
      )}

      {studio?.latestJob &&
        (studio.latestJob.status === 'PENDING' ||
          studio.latestJob.status === 'VALIDATING' ||
          studio.latestJob.status === 'PROMPTING' ||
          studio.latestJob.status === 'STORYBOARDING') && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-violet-500/30 bg-violet-500/10 p-3.5 text-xs text-violet-200">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-violet-400" />
              <span>
                Job <strong className="font-semibold">{studio.latestJob.status}</strong> (Stage {studio.latestJob.currentStage}). Click Refresh Status to load completed results.
              </span>
            </div>
          </div>
        )}

      {studio?.latestJob && studio.latestJob.status === 'FAILED' && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
          <p className="font-semibold">
            Last AI Job Failed ({studio.latestJob.errorCode ?? 'ERROR'})
          </p>
          <p className="mt-1 text-red-300/90">
            {studio.latestJob.errorMessage ?? 'The stage could not complete.'}
          </p>
        </div>
      )}

      {loading && !studio ? (
        <div className="space-y-3 py-4">
          <div className="h-16 animate-pulse rounded-lg bg-white/5" />
          <div className="h-28 animate-pulse rounded-lg bg-white/5" />
        </div>
      ) : studio ? (
        <div className="space-y-6">
          {/* Enhanced Brief Section */}
          {studio.latestEnhancedBrief && (
            <div className="rounded-lg border border-white/10 bg-[#191F2E]/70 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                Enhanced Brief (Stage P2)
              </h3>
              <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-slate-400">Refined Topic: </span>
                  <span className="text-slate-200">{studio.latestEnhancedBrief.refinedTopic}</span>
                </div>
                <div>
                  <span className="text-slate-400">Target Audience: </span>
                  <span className="text-slate-200">{studio.latestEnhancedBrief.targetAudience}</span>
                </div>
                <div>
                  <span className="text-slate-400">Core Angle: </span>
                  <span className="text-slate-200">{studio.latestEnhancedBrief.coreAngle}</span>
                </div>
                <div>
                  <span className="text-slate-400">Visual Tone: </span>
                  <span className="text-slate-200">{studio.latestEnhancedBrief.visualTone}</span>
                </div>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-300">
                {studio.latestEnhancedBrief.keyPoints.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          {/* STEP 1: SCRIPT SECTION */}
          <div className="space-y-4 rounded-lg border border-white/10 bg-[#0E111B]/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-violet-400" />
                <h3 className="text-sm font-semibold text-white">1. Video Script</h3>
                {activeScript?.isApproved && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    <Lock className="h-3 w-3" /> Approved & Locked
                  </span>
                )}
                {activeScript?.supersededAt && (
                  <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[11px] text-slate-300">
                    Superseded
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {studio.scripts.length > 0 && (
                  <select
                    aria-label="Script version"
                    value={activeScript?.id ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      guardUnsaved(() => {
                        setEditingScript(false);
                        setScriptDraft(null);
                        setSelectedScriptId(nextId);
                      });
                    }}
                    className="creatiq-input h-8 w-auto py-1 text-xs"
                  >
                    {studio.scripts.map((s) => (
                      <option key={s.id} value={s.id}>
                        v{s.version} ({s.source === 'ai' ? 'AI' : 'Edit'})
                        {s.isApproved ? ' ★ Approved' : s.supersededAt ? ' (Superseded)' : ''}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={handleGenerateScript}
                  disabled={busyAction !== null || scriptCapReached || budgetBlocked}
                  className="creatiq-btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
                >
                  {busyAction === 'generate-script'
                    ? 'Queueing...'
                    : studio.scripts.length === 0
                      ? 'Generate Brief & Script'
                      : 'Regenerate Script'}
                </button>
              </div>
            </div>

            {studio.scripts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/15 p-5 text-center text-xs text-slate-400">
                No script versions generated yet. Click <strong>Generate Brief & Script</strong> to create your first draft.
              </div>
            ) : activeScript && editingScript && scriptDraft ? (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      Script Title
                    </label>
                    <input
                      type="text"
                      value={scriptDraft.title}
                      onChange={(e) =>
                        setScriptDraft({ ...scriptDraft, title: e.target.value })
                      }
                      className="creatiq-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      Estimated Duration (sec · allowed {studio.durationBounds.minSec}–{studio.durationBounds.maxSec}s)
                    </label>
                    <input
                      type="number"
                      min={15}
                      max={90}
                      value={scriptDraft.estimatedDurationSec}
                      onChange={(e) =>
                        setScriptDraft({
                          ...scriptDraft,
                          estimatedDurationSec: Number(e.target.value),
                        })
                      }
                      className="creatiq-input text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Hook</label>
                  <textarea
                    rows={2}
                    value={scriptDraft.hook}
                    onChange={(e) =>
                      setScriptDraft({ ...scriptDraft, hook: e.target.value })
                    }
                    className="creatiq-input text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Body</label>
                  <textarea
                    rows={3}
                    value={scriptDraft.body}
                    onChange={(e) =>
                      setScriptDraft({ ...scriptDraft, body: e.target.value })
                    }
                    className="creatiq-input text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">CTA</label>
                  <input
                    type="text"
                    value={scriptDraft.cta}
                    onChange={(e) =>
                      setScriptDraft({ ...scriptDraft, cta: e.target.value })
                    }
                    className="creatiq-input text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Full Narration ({liveDraftWordCount} words · allowed {studio.durationBounds.minWords}–{studio.durationBounds.maxWords})
                  </label>
                  <textarea
                    rows={4}
                    value={scriptDraft.fullNarration}
                    onChange={(e) =>
                      setScriptDraft({ ...scriptDraft, fullNarration: e.target.value })
                    }
                    className="creatiq-input text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSaveEditedScript()}
                    disabled={busyAction !== null}
                    className="creatiq-btn-primary px-3 py-1.5 text-xs"
                  >
                    {busyAction === 'save-script' ? 'Saving New Version...' : 'Save as New Version'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      guardUnsaved(() => {
                        setEditingScript(false);
                        setScriptDraft(null);
                      })
                    }
                    className="creatiq-btn-secondary px-3 py-1.5 text-xs"
                  >
                    Cancel Edit
                  </button>
                </div>
              </div>
            ) : activeScript ? (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                  <span className="font-semibold text-white">{activeScript.title}</span>
                  <span>
                    {activeScript.estimatedDurationSec}s · {activeScript.wordCount} words
                  </span>
                </div>
                <div className="space-y-2 rounded-lg border border-white/10 bg-[#191F2E]/60 p-3 text-slate-300">
                  <p>
                    <strong className="text-slate-100">Hook:</strong> {activeScript.hook}
                  </p>
                  <p>
                    <strong className="text-slate-100">Body:</strong> {activeScript.body}
                  </p>
                  <p>
                    <strong className="text-slate-100">CTA:</strong> {activeScript.cta}
                  </p>
                </div>
                <p className="rounded-lg border border-white/5 bg-[#151A28] p-3 leading-relaxed text-slate-300">
                  <strong className="block text-[11px] uppercase tracking-wide text-slate-400">
                    Full Narration
                  </strong>
                  {activeScript.fullNarration}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => beginEditScript(activeScript)}
                    disabled={busyAction !== null}
                    className="creatiq-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    {activeScript.isApproved ? 'Edit (Create New Version)' : 'Edit Script'}
                  </button>

                  {!activeScript.isApproved && !activeScript.supersededAt && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApproveScript(false)}
                        disabled={busyAction !== null}
                        className="rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-600/30 disabled:opacity-50"
                      >
                        {busyAction === 'approve-script' ? 'Approving...' : 'Approve Script'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApproveScript(true)}
                        disabled={busyAction !== null || boardCapReached || budgetBlocked}
                        className="creatiq-btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
                      >
                        {busyAction === 'approve-and-board'
                          ? 'Approving & Queueing...'
                          : 'Approve & Generate Storyboard'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          {/* STEP 2: STORYBOARD SECTION */}
          <div className="space-y-4 rounded-lg border border-white/10 bg-[#0E111B]/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clapperboard className="h-4 w-4 text-violet-400" />
                <h3 className="text-sm font-semibold text-white">2. Storyboard Scenes</h3>
                {activeBoard?.isApproved && !activeBoard.isOutdated && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    <Lock className="h-3 w-3" /> Approved & Locked (STOP)
                  </span>
                )}
                {activeBoard?.isOutdated && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium text-amber-200">
                    <AlertTriangle className="h-3 w-3" /> Outdated
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {studio.storyboards.length > 0 && (
                  <select
                    aria-label="Storyboard version"
                    value={activeBoard?.id ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      guardUnsaved(() => {
                        setEditingBoard(false);
                        setScenesDraft(null);
                        setSelectedBoardId(nextId);
                      });
                    }}
                    className="creatiq-input h-8 w-auto py-1 text-xs"
                  >
                    {studio.storyboards.map((b) => (
                      <option key={b.id} value={b.id}>
                        v{b.version} ({b.source === 'ai' ? 'AI' : 'Edit'}) · {b.totalDurationSec}s
                        {b.isApproved ? ' ★ Approved' : b.isOutdated ? ' (Outdated)' : ''}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={handleGenerateStoryboard}
                  disabled={
                    busyAction !== null ||
                    !approvedScript ||
                    boardCapReached ||
                    budgetBlocked
                  }
                  className="creatiq-btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
                >
                  {busyAction === 'generate-board'
                    ? 'Queueing...'
                    : activeBoard?.isOutdated
                      ? 'Regenerate Storyboard'
                      : 'Generate Storyboard'}
                </button>
              </div>
            </div>

            {!approvedScript && (
              <div className="rounded-lg border border-dashed border-white/15 p-4 text-xs text-slate-400">
                Approve a script version above before generating a storyboard.
              </div>
            )}

            {activeBoard?.isOutdated && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <p className="font-semibold">Storyboard Outdated — Script Changed</p>
                  <p className="text-amber-300/80">
                    {activeBoard.outdatedReason || 'A newer script was generated or edited.'} Approve the script you want, then click <strong>Regenerate Storyboard</strong>.
                  </p>
                </div>
              </div>
            )}

            {approvedScript && studio.storyboards.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/15 p-5 text-center text-xs text-slate-400">
                Script v{approvedScript.version} is approved. Click <strong>Generate Storyboard</strong> to create scene breakdowns.
              </div>
            ) : activeBoard && editingBoard && scenesDraft ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                  <span>
                    Editing scenes from Storyboard v{activeBoard.version} (will save as new version)
                  </span>
                  <span
                    className={cn(
                      'font-semibold',
                      liveSceneDurationSum >= studio.durationBounds.minSec &&
                        liveSceneDurationSum <= studio.durationBounds.maxSec
                        ? 'text-emerald-300'
                        : 'text-red-300',
                    )}
                  >
                    Total Duration: {liveSceneDurationSum}s (Allowed: {studio.durationBounds.minSec}–{studio.durationBounds.maxSec}s)
                  </span>
                </div>

                {scenesDraft.map((scene, idx) => (
                  <div
                    key={idx}
                    className="space-y-2 rounded-lg border border-white/10 bg-[#191F2E] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">Scene {idx + 1}</span>
                      <div className="flex items-center gap-2">
                        <select
                          value={scene.motionPreset}
                          onChange={(e) => {
                            const next = [...scenesDraft];
                            next[idx] = {
                              ...scene,
                              motionPreset: e.target.value as MotionPreset,
                            };
                            setScenesDraft(next);
                          }}
                          className="creatiq-input h-7 w-auto py-0.5 text-xs"
                        >
                          {MOTION_PRESETS.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          max={90}
                          value={scene.estimatedDurationSec}
                          onChange={(e) => {
                            const next = [...scenesDraft];
                            next[idx] = {
                              ...scene,
                              estimatedDurationSec: Number(e.target.value),
                            };
                            setScenesDraft(next);
                          }}
                          className="creatiq-input h-7 w-16 py-0.5 text-xs"
                        />
                        {scenesDraft.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setScenesDraft(scenesDraft.filter((_, sIdx) => sIdx !== idx))
                            }
                            className="text-red-400 hover:text-red-300"
                            aria-label={`Remove scene ${idx + 1}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="text"
                      placeholder="Narration text"
                      value={scene.narrationText}
                      onChange={(e) => {
                        const next = [...scenesDraft];
                        next[idx] = { ...scene, narrationText: e.target.value };
                        setScenesDraft(next);
                      }}
                      className="creatiq-input text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Visual prompt for animated still"
                      value={scene.visualPrompt}
                      onChange={(e) => {
                        const next = [...scenesDraft];
                        next[idx] = { ...scene, visualPrompt: e.target.value };
                        setScenesDraft(next);
                      }}
                      className="creatiq-input text-xs"
                    />
                  </div>
                ))}

                <div className="flex flex-wrap items-center gap-2">
                  {scenesDraft.length < 12 && (
                    <button
                      type="button"
                      onClick={() =>
                        setScenesDraft([
                          ...scenesDraft,
                          {
                            sceneOrder: scenesDraft.length + 1,
                            narrationText: 'New beat narration',
                            visualPrompt: 'Clean animated still scene prompt',
                            motionPreset: 'zoom_in',
                            estimatedDurationSec: 5,
                          },
                        ])
                      }
                      className="creatiq-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Scene
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSaveEditedStoryboard()}
                    disabled={busyAction !== null}
                    className="creatiq-btn-primary px-3 py-1.5 text-xs"
                  >
                    {busyAction === 'save-board' ? 'Saving...' : 'Save New Storyboard Version'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      guardUnsaved(() => {
                        setEditingBoard(false);
                        setScenesDraft(null);
                      })
                    }
                    className="creatiq-btn-secondary px-3 py-1.5 text-xs"
                  >
                    Cancel Edit
                  </button>
                </div>
              </div>
            ) : activeBoard ? (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                  <span>
                    {activeBoard.sceneCount} scenes · Total {activeBoard.totalDurationSec}s
                  </span>
                  <span className="text-slate-400">
                    Allowed total: {studio.durationBounds.minSec}–{studio.durationBounds.maxSec}s
                  </span>
                </div>

                <div className="space-y-2">
                  {activeBoard.scenes.map((scene) => (
                    <div
                      key={scene.id}
                      className="rounded-lg border border-white/10 bg-[#191F2E]/70 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          Scene {scene.sceneOrder}
                        </span>
                        <span className="rounded bg-white/5 px-2 py-0.5 text-[11px] text-violet-300">
                          {scene.motionPreset} · {scene.estimatedDurationSec}s
                        </span>
                      </div>
                      <p className="mt-1.5 text-slate-200">{scene.narrationText}</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Visual still prompt: {scene.visualPrompt}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {!activeBoard.isOutdated && (
                    <button
                      type="button"
                      onClick={() => beginEditBoard(activeBoard)}
                      disabled={busyAction !== null}
                      className="creatiq-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      {activeBoard.isApproved
                        ? 'Edit (Create New Version)'
                        : 'Edit Scenes'}
                    </button>
                  )}

                  {!activeBoard.isApproved && !activeBoard.isOutdated && !activeBoard.supersededAt && (
                    <button
                      type="button"
                      onClick={handleApproveStoryboard}
                      disabled={busyAction !== null}
                      className="rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-600/30 disabled:opacity-50"
                    >
                      {busyAction === 'approve-board'
                        ? 'Approving...'
                        : 'Approve Storyboard (Finish Pre-Production)'}
                    </button>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Explicit UNKNOWN Retry Confirmation Dialog */}
      {showUnknownRetryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unknown-retry-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-amber-500/40 bg-[#121622] p-5 text-xs text-slate-200 shadow-2xl">
            <h3 id="unknown-retry-title" className="text-sm font-semibold text-amber-200">
              Confirm Retry of Timed-Out Stage
            </h3>
            <p className="leading-relaxed text-slate-300">
              The previous request timed out before returning a response. Its reserved cost stays counted toward your daily cap, and retrying will issue a new AI call that <strong>may charge again</strong>.
            </p>
            <label className="flex items-start gap-2 rounded-lg border border-white/10 bg-[#191F2E] p-3 text-slate-200">
              <input
                type="checkbox"
                checked={confirmRetryCharge}
                onChange={(e) => setConfirmRetryCharge(e.target.checked)}
                className="mt-0.5"
              />
              <span>I understand retrying this UNKNOWN stage may charge my daily budget again.</span>
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowUnknownRetryModal(false)}
                className="creatiq-btn-secondary px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!confirmRetryCharge || busyAction === 'retry-unknown'}
                onClick={() => void handleConfirmRetryUnknown()}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {busyAction === 'retry-unknown' ? 'Retrying...' : 'Confirm & Retry Stage'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Edits Loss Warning Dialog */}
      {pendingDiscardCallback && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-edits-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-amber-500/40 bg-[#121622] p-5 text-xs text-slate-200 shadow-2xl">
            <h3 id="unsaved-edits-title" className="text-sm font-semibold text-white">
              Unsaved Edits Will Be Lost
            </h3>
            <p className="leading-relaxed text-slate-300">
              You have unsaved changes in the Script or Storyboard editor. Continuing will discard those edits.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDiscardCallback(null)}
                className="creatiq-btn-secondary px-3 py-1.5 text-xs"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  const cb = pendingDiscardCallback;
                  setPendingDiscardCallback(null);
                  setEditingScript(false);
                  setScriptDraft(null);
                  setEditingBoard(false);
                  setScenesDraft(null);
                  cb();
                }}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
              >
                Discard Edits & Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
