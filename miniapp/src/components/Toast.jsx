import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, XCircle, Info, X } from 'lucide-react';

export default function Toast({ message, type = 'success', onClose }) {
  useEffect(() => {
    const timer = setTimeout(() => onClose(), 4200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message]);

  const IconMap = {
    success: <CheckCircle2 className="text-success shrink-0" size={16} />,
    error: <XCircle className="text-danger shrink-0" size={16} />,
    info: <Info className="text-brand shrink-0" size={16} />,
  };

  const badgeBg = {
    success: 'bg-success-soft border-success/25',
    error: 'bg-danger-soft border-danger/25',
    info: 'bg-brand-soft border-brand/25',
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
      style={{
        position: 'fixed',
        top: '18px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 9999,
        width: '90%',
        maxWidth: '390px',
      }}
      className="px-3.5 py-2.5 rounded-2xl bg-surface/95 border border-border-strong backdrop-blur-xl flex items-center gap-3 shadow-float"
    >
      <div className={`flex items-center justify-center w-8 h-8 rounded-xl border shrink-0 ${badgeBg[type] || badgeBg.info}`}>
        {IconMap[type] || IconMap.info}
      </div>
      <p className="text-xs font-semibold leading-snug text-ink flex-1 text-left select-none">{message}</p>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss notification"
        className="text-ink-faint hover:text-ink p-1 rounded-lg transition-colors shrink-0"
      >
        <X size={14} />
      </button>
    </motion.div>
  );
}
