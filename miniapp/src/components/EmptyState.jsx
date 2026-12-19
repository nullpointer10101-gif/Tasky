import React from 'react';
import { motion } from 'framer-motion';
import { Inbox } from 'lucide-react';

export default function EmptyState({
  icon: Icon = Inbox,
  title = 'Nothing here yet',
  message = 'Check back later for updates.',
  action = null,
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-surface border border-border rounded-2xl p-8 text-center flex flex-col items-center justify-center"
    >
      <div className="w-12 h-12 rounded-2xl bg-surface-soft border border-border flex items-center justify-center mb-3.5 text-ink-soft">
        <Icon size={22} strokeWidth={1.75} />
      </div>
      <h3 className="text-sm font-bold text-ink mb-1">{title}</h3>
      <p className="text-xs text-ink-soft max-w-xs leading-relaxed">{message}</p>
      {action && <div className="mt-4">{action}</div>}
    </motion.div>
  );
}
