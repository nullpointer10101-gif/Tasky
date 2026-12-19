import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Rocket, CheckCircle2, Clock, ShieldCheck, Zap, ArrowUpRight } from 'lucide-react';

export default function TokenListingModal({ isOpen, onClose }) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.96, y: 16, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 16, opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-sm bg-surface border border-border rounded-3xl p-6 shadow-2xl overflow-hidden"
          >
            <button
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 p-2 rounded-xl text-ink-faint hover:text-ink hover:bg-surface-soft transition-colors"
              aria-label="Close modal"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-3 mb-5">
              <div className="w-11 h-11 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand shrink-0">
                <Rocket size={20} />
              </div>
              <div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-brand block">
                  Token Roadmap
                </span>
                <h2 className="font-display text-lg font-bold text-ink">TASKY TGE &amp; Listing</h2>
              </div>
            </div>

            <div className="space-y-3">
              {/* Phase 1 */}
              <div className="bg-surface-soft border border-brand/30 rounded-2xl p-3.5 relative overflow-hidden">
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={17} className="text-brand mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <h4 className="text-sm font-semibold text-ink">Phase 1: Distribution</h4>
                      <span className="font-mono text-[11px] font-bold text-brand tabular-nums">87%</span>
                    </div>
                    <p className="text-xs text-ink-soft leading-relaxed">
                      Community mining, task missions, and airdrop allocation.
                    </p>
                    <div className="w-full h-1.5 bg-surface border border-border rounded-full mt-2.5 overflow-hidden">
                      <div className="h-full bg-brand w-[87%] rounded-full" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Phase 2 */}
              <div className="bg-surface-soft border border-border rounded-2xl p-3.5">
                <div className="flex items-start gap-3">
                  <ShieldCheck size={17} className="text-ink-soft mt-0.5 shrink-0" />
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <h4 className="text-sm font-semibold text-ink">Phase 2: Security &amp; Audit</h4>
                      <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-[10px] font-mono text-ink-faint">
                        Upcoming
                      </span>
                    </div>
                    <p className="text-xs text-ink-soft leading-relaxed">
                      Smart contract audits, anti-bot verification, and treasury checks.
                    </p>
                  </div>
                </div>
              </div>

              {/* Phase 3 */}
              <div className="bg-surface-soft border border-border rounded-2xl p-3.5">
                <div className="flex items-start gap-3">
                  <Clock size={17} className="text-ink-soft mt-0.5 shrink-0" />
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <h4 className="text-sm font-semibold text-ink">Phase 3: Exchange Listing</h4>
                      <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-[10px] font-mono text-ink-faint">
                        Q4 2026
                      </span>
                    </div>
                    <p className="text-xs text-ink-soft leading-relaxed">
                      Token Generation Event (TGE) and CEX/DEX liquidity launch.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 p-3 rounded-2xl bg-brand-soft border border-brand/20 flex items-center gap-2.5">
              <Zap size={15} className="text-brand shrink-0" />
              <p className="text-xs text-ink-soft leading-snug">
                All in-app <strong className="text-ink">TASKY</strong> balances convert 1:1 on launch.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full mt-4 py-3 rounded-2xl bg-brand hover:opacity-95 text-brand-ink font-semibold text-sm flex items-center justify-center gap-1.5 transition-all active:scale-[0.99]"
            >
              Back to Workspace
              <ArrowUpRight size={15} />
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
