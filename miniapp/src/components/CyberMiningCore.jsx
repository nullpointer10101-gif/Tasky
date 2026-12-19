import React, { useEffect, useRef } from 'react';
import { Cpu, Play, CheckCircle2, Clock, Link2, Loader2, ArrowUpRight } from 'lucide-react';

export default function CyberMiningCore({
  activeSession,
  baseMined = 0,
  speedPerHour = 10,
  currentLevel = 1,
  nextTier,
  onClaim,
  onStart,
  claiming = false,
  starting = false,
  timeLeft = '04:00:00',
  isConnected = true,
  onConnect,
}) {
  const intRef = useRef(null);
  const decRef = useRef(null);
  const progressRef = useRef(null);
  const nextTargetRef = useRef(null);

  const isSessionComplete = Boolean(
    activeSession &&
      (timeLeft === '00:00:00' ||
        (activeSession.ends_at && new Date(activeSession.ends_at).getTime() <= Date.now()))
  );

  useEffect(() => {
    let rafId;
    let lastUpdate = 0;

    const updateOdometer = (now) => {
      if (now - lastUpdate >= 50) {
        lastUpdate = now;

        const ratePerSec = Number(speedPerHour || 0) / 3600;
        let currentVal = Number(baseMined || 0);
        let pct = 0;

        if (activeSession?.started_at && activeSession?.ends_at) {
          const startMs = new Date(activeSession.started_at).getTime();
          const endMs = new Date(activeSession.ends_at).getTime();
          const totalMs = Math.max(1, endMs - startMs);
          const elapsedMs = Math.max(0, Math.min(totalMs, Date.now() - startMs));
          const computed = (elapsedMs / 1000) * ratePerSec;
          currentVal = Math.max(currentVal, computed);
          pct = Math.min(100, Math.max(0, (elapsedMs / totalMs) * 100));
        } else if (isSessionComplete) {
          pct = 100;
        }

        const fixed = currentVal.toFixed(4);
        const [intPart, decPart] = fixed.split('.');

        if (intRef.current) {
          intRef.current.textContent = Number(intPart || 0).toLocaleString();
        }
        if (decRef.current) {
          decRef.current.textContent = `.${decPart || '0000'}`;
        }
        if (progressRef.current) {
          progressRef.current.style.width = `${pct.toFixed(2)}%`;
        }
        if (nextTargetRef.current) {
          if (nextTier?.required_earned !== undefined) {
            nextTargetRef.current.textContent = `${Number(nextTier.required_earned).toLocaleString()} TASKY`;
          } else {
            nextTargetRef.current.textContent = `${pct.toFixed(1)}% Cycle`;
          }
        }
      }

      if (activeSession && !isSessionComplete) {
        rafId = requestAnimationFrame(updateOdometer);
      }
    };

    rafId = requestAnimationFrame(updateOdometer);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [activeSession, baseMined, speedPerHour, isSessionComplete, nextTier]);

  const statusText = !activeSession
    ? 'Standby'
    : isSessionComplete
    ? 'Ready to Claim'
    : 'Running Cycle';

  return (
    <div className="bg-surface border border-border rounded-3xl p-5 sm:p-6 shadow-sm">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-2xl border flex items-center justify-center ${
              activeSession && !isSessionComplete
                ? 'bg-brand-soft border-brand/30 text-brand'
                : isSessionComplete
                ? 'bg-success/10 border-success/30 text-success'
                : 'bg-surface-soft border-border text-ink-soft'
            }`}
          >
            <Cpu size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-sm font-bold text-ink">Compute Rig</h3>
              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-surface-soft border border-border text-ink-soft">
                Tier {currentLevel}
              </span>
            </div>
            <p className="text-xs text-ink-faint mt-0.5">4-hour automated yield cycle</p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold border ${
            isSessionComplete
              ? 'bg-success/10 border-success/25 text-success'
              : activeSession
              ? 'bg-brand-soft border-brand/25 text-brand'
              : 'bg-surface-soft border-border text-ink-faint'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              isSessionComplete
                ? 'bg-success'
                : activeSession
                ? 'bg-brand animate-pulse'
                : 'bg-ink-faint'
            }`}
          />
          {statusText}
        </span>
      </div>

      {/* Live Odometer Telemetry Display */}
      <div className="p-5 rounded-2xl bg-surface-soft border border-border mb-5">
        <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-ink-faint mb-2">
          <span>Session Yield</span>
          <span>+{Number(speedPerHour || 0).toLocaleString()} TASKY / hr</span>
        </div>

        <div className="flex items-baseline gap-1.5 my-2">
          <span
            ref={intRef}
            className="font-mono text-4xl sm:text-5xl font-bold tracking-tight text-ink tabular-nums"
          >
            {Math.floor(Number(baseMined || 0)).toLocaleString()}
          </span>
          <span
            ref={decRef}
            className="font-mono text-lg sm:text-xl font-semibold text-ink-faint tabular-nums"
          >
            .{Number(baseMined || 0).toFixed(4).split('.')[1]}
          </span>
          <span className="ml-auto text-xs font-mono font-semibold text-brand">TASKY</span>
        </div>

        {/* Precision Linear Progress Bar */}
        <div className="mt-4">
          <div className="w-full h-2 rounded-full bg-surface border border-border overflow-hidden">
            <div
              ref={progressRef}
              className={`h-full rounded-full transition-all duration-150 ${
                isSessionComplete ? 'bg-success' : 'bg-brand'
              }`}
              style={{ width: isSessionComplete ? '100%' : '0%' }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-ink-faint mt-2">
            <span className="inline-flex items-center gap-1">
              <Clock size={12} />
              {activeSession ? (isSessionComplete ? 'Cycle Complete' : `${timeLeft} left`) : '4h Duration'}
            </span>
            <span ref={nextTargetRef} className="tabular-nums">
              {nextTier?.required_earned
                ? `${Number(nextTier.required_earned).toLocaleString()} TASKY`
                : '0.0% Cycle'}
            </span>
          </div>
        </div>
      </div>

      {/* Action Footer */}
      {!isConnected && onConnect ? (
        <button
          type="button"
          onClick={onConnect}
          className="w-full py-3.5 px-4 rounded-2xl bg-brand hover:opacity-95 text-brand-ink font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
        >
          <Link2 size={16} />
          Connect TON Wallet to Activate Rig
        </button>
      ) : isSessionComplete ? (
        <button
          type="button"
          onClick={onClaim}
          disabled={claiming}
          className="w-full py-3.5 px-4 rounded-2xl bg-success hover:opacity-95 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-60"
        >
          {claiming ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              Settling Session...
            </>
          ) : (
            <>
              <CheckCircle2 size={16} />
              Claim Session Output
              <ArrowUpRight size={15} />
            </>
          )}
        </button>
      ) : activeSession ? (
        <div className="w-full py-3.5 px-4 rounded-2xl bg-surface-soft border border-border text-ink-soft font-mono text-xs font-semibold flex items-center justify-center gap-2">
          <Clock size={14} className="text-brand" />
          Mining in progress · Claim unlocks in {timeLeft}
        </div>
      ) : (
        <button
          type="button"
          onClick={onStart}
          disabled={starting}
          className="w-full py-3.5 px-4 rounded-2xl bg-brand hover:opacity-95 text-brand-ink font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-60"
        >
          {starting ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              Initializing Rig...
            </>
          ) : (
            <>
              <Play size={16} />
              Start 4-Hour Mining Cycle
            </>
          )}
        </button>
      )}
    </div>
  );
}
