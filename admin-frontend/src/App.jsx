import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import LiveActivity from './pages/LiveActivity';
import Ads from './pages/Ads';
import DynamicSettings from './pages/DynamicSettings';
import TaskManagement from './pages/TaskManagement';
import TaskReviews from './pages/TaskReviews';
import Withdrawals from './pages/Withdrawals';
import GramClaims from './pages/GramClaims';
import GramWatchers from './pages/GramWatchers';
import GramWithdrawals from './pages/GramWithdrawals';
import Users from './pages/Users';
import Broadcast from './pages/Broadcast';
import Settings from './pages/Settings';
import Machines from './pages/Machines';
import SpecialOffers from './pages/SpecialOffers';
import ReactorClaims from './pages/ReactorClaims';
import PromoCodes from './pages/PromoCodes';
import NftHolders from './pages/NftHolders';
import GramDeposits from './pages/GramDeposits';
import LeaderboardRewards from './pages/LeaderboardRewards';
import ChampionshipPayouts from './pages/ChampionshipPayouts';
import TreasuryAndSystem from './pages/TreasuryAndSystem';
import DogsCampaign from './pages/DogsCampaign';
import { ThemeProvider } from './ThemeContext';

import api from './api';
import { Toaster } from 'react-hot-toast';

function App() {
  const [auth, setAuth] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const checkAuth = async () => {
      const savedPass = localStorage.getItem('tasky_admin_password');
      if (!savedPass) {
        setLoading(false);
        return;
      }
      try {
        await api.get('/stats');
        setAuth(true);
      } catch (err) {
        localStorage.removeItem('tasky_admin_password');
      } finally {
        setLoading(false);
      }
    };
    checkAuth();
  }, []);

  if (loading) {
    return (
      <ThemeProvider>
        <div className="h-screen bg-bg flex flex-col items-center justify-center gap-3 text-ink">
          <div className="w-8 h-8 rounded-full border-2 border-border border-t-brand animate-spin" />
          <span className="font-mono text-xs uppercase tracking-widest text-ink-faint">
            Verifying Vault Session...
          </span>
        </div>
      </ThemeProvider>
    );
  }

  const basename =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')
      ? '/admin'
      : '/';

  return (
    <ThemeProvider>
      <BrowserRouter basename={basename}>
        <Toaster
          position="top-right"
          toastOptions={{
            style: {
              background: 'var(--surface)',
              color: 'var(--ink)',
              border: '1px solid var(--border)',
              borderRadius: '14px',
              fontSize: '13px',
            },
          }}
        />
        <Routes>
          <Route path="/login" element={!auth ? <Login setAuth={setAuth} /> : <Navigate to="/" />} />

          {auth ? (
            <Route path="/" element={<Layout setAuth={setAuth} />}>
              <Route index element={<Dashboard />} />
              <Route path="live-activity" element={<LiveActivity />} />
              <Route path="ads" element={<Ads />} />
              <Route path="settings" element={<DynamicSettings />} />
              <Route path="tasks" element={<TaskManagement />} />
              <Route path="reviews" element={<TaskReviews />} />
              <Route path="withdrawals" element={<Withdrawals />} />
              <Route path="gram-claims" element={<GramClaims />} />
              <Route path="gram-watchers" element={<GramWatchers />} />
              <Route path="gram-withdrawals" element={<GramWithdrawals />} />
              <Route path="reactor-claims" element={<ReactorClaims />} />
              <Route path="nft-holders" element={<NftHolders />} />
              <Route path="gram-deposits" element={<GramDeposits />} />
              <Route path="treasury-status" element={<TreasuryAndSystem />} />
              <Route path="dogs-campaign" element={<DogsCampaign />} />
              <Route path="leaderboard-rewards" element={<LeaderboardRewards />} />
              <Route path="championship-payouts" element={<ChampionshipPayouts />} />

              <Route path="users" element={<Users />} />
              <Route path="broadcast" element={<Broadcast />} />
              <Route path="machines" element={<Machines />} />
              <Route path="special-offers" element={<SpecialOffers />} />
              <Route path="promocodes" element={<PromoCodes />} />
              <Route path="system-settings" element={<Settings />} />
            </Route>
          ) : (
            <Route path="*" element={<Navigate to="/login" />} />
          )}
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
