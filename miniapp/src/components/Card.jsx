import React from 'react';
import { motion } from 'framer-motion';

export const cardVariants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } },
  exit: { opacity: 0, y: -6 },
};

export default function Card({ children, className = '', padding = 'p-4', interactive = false, ...props }) {
  return (
    <motion.div
      variants={cardVariants}
      whileHover={interactive ? { y: -1 } : undefined}
      className={`bg-surface border border-border rounded-2xl shadow-soft overflow-hidden transition-colors ${
        interactive ? 'hover:border-border-strong cursor-pointer' : ''
      } ${padding} ${className}`}
      {...props}
    >
      {children}
    </motion.div>
  );
}
