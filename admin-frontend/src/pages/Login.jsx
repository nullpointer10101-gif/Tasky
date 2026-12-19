import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ArrowRight, Command, Sun, Moon } from 'lucide-react';
import api from '../api';
import toast from 'react-hot-toast';
import { useTheme } from '../ThemeContext';

export default function Login({ setAuth }) {
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      localStorage.setItem('tasky_admin_password', password);
      await api.get('/stats');
      setAuth(true);
      toast.success('Vault Unlocked');
      navigate('/');
    } catch (error) {
      if (error.response?.status === 401) {
        localStorage.removeItem('tasky_admin_password');
        toast.error('Invalid Master Password');
      } else {
        toast.error(error.response?.data?.error || 'Server/Database connection error');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg text-ink flex items-center justify-center p-4 relative">
      <button
        type="button"
        onClick={toggleTheme}
        className="fixed top-5 right-5 p-2.5 rounded-xl bg-surface-soft border border-border text-ink-soft hover:text-ink transition-colors"
        aria-label="Toggle Theme"
      >
        {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      </button>

      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-brand text-brand-ink flex items-center justify-center shrink-0">
            <Command size={20} />
          </div>
          <div>
            <span className="text-[10px] font-mono font-semibold uppercase tracking-widest text-brand block">
              Tasky Operations
            </span>
            <h1 className="font-display text-2xl font-bold text-ink tracking-tight">
              Admin Vault
            </h1>
          </div>
        </div>

        <form
          onSubmit={handleLogin}
          className="bg-surface-soft p-6 rounded-3xl border border-border shadow-xl space-y-5"
        >
          <div>
            <label className="block text-[11px] font-mono font-semibold text-ink-soft mb-2 uppercase tracking-wider">
              Master Access Key
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-faint">
                <Lock size={16} />
              </div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-bg border border-border rounded-2xl pl-10 pr-4 py-3.5 text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand transition-colors font-mono tracking-widest text-base"
                placeholder="••••••••••••"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-brand hover:opacity-95 text-brand-ink font-semibold py-3.5 px-4 rounded-2xl transition-all flex items-center justify-center gap-2 disabled:opacity-60 text-sm"
          >
            {loading ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Verifying Key...
              </>
            ) : (
              <>
                Unlock Operations Console
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>

        <p className="text-center text-ink-faint font-mono text-[10px] uppercase tracking-widest mt-6">
          Authorized Operators Only · Tasky Workspace
        </p>
      </div>
    </div>
  );
}
