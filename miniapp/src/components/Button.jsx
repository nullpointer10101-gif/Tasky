import React from 'react';
import { motion } from 'framer-motion';

export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}) {
  const baseStyle =
    'inline-flex items-center justify-center gap-2 font-semibold tracking-tight transition-all focus:outline-none rounded-xl select-none';

  const variants = {
    primary: 'bg-brand text-white shadow-sm hover:opacity-90 active:opacity-95',
    emerald: 'bg-success text-white shadow-sm hover:opacity-90 active:opacity-95',
    secondary: 'bg-surface-soft text-ink hover:bg-surface-hover border border-border-strong',
    outline: 'bg-transparent border border-border-strong text-ink hover:bg-surface-soft',
    danger: 'bg-danger text-white hover:opacity-90',
    ghost: 'bg-transparent text-ink-soft hover:text-ink hover:bg-surface-soft',
  };

  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2.5 text-sm',
    lg: 'px-5 py-3.5 text-base',
  };

  return (
    <motion.button
      whileTap={{ scale: 0.98 }}
      className={`${baseStyle} ${variants[variant] || variants.primary} ${sizes[size] || sizes.md} ${className} disabled:opacity-50 disabled:cursor-not-allowed`}
      {...props}
    >
      {children}
    </motion.button>
  );
}
