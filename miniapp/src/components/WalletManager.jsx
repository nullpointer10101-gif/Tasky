import React, { useEffect, useState } from 'react';
import { useTonConnectUI, useTonAddress } from '@tonconnect/ui-react';
import { saveWalletAddress, disconnectWallet } from '../api';
import { useToast } from '../App';
import { AlertTriangle } from 'lucide-react';

export default function WalletManager({ user, refreshUser }) {
  const [tonConnectUI] = useTonConnectUI();
  const walletAddress = useTonAddress();
  const { showToast } = useToast();

  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [pendingWallet, setPendingWallet] = useState(null);
  const [oldWallet, setOldWallet] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [prevWalletAddress, setPrevWalletAddress] = useState(null);

  useEffect(() => {
    let isMounted = true;

    if (prevWalletAddress && !walletAddress) {
      disconnectWallet(user?.telegram_id || '123456').catch(console.error);
    }

    if (walletAddress && walletAddress !== prevWalletAddress) {
      const bindWallet = async () => {
        try {
          const { data, error } = await saveWalletAddress(
            user?.telegram_id || '123456',
            walletAddress,
            false
          );
          if (error) {
            if (!isMounted) return;
            showToast(error, 'error');
            tonConnectUI.disconnect();
          } else if (data) {
            if (!isMounted) return;
            if (data.needs_confirmation) {
              setOldWallet(data.old_wallet);
              setPendingWallet(walletAddress);
              setShowConfirmModal(true);
            } else {
              if (data.reset) {
                showToast('Wallet updated. Progress reset.', 'info');
              } else {
                showToast('Wallet successfully bound to mining.', 'success');
              }
              refreshUser();
            }
          }
        } catch (err) {
          if (!isMounted) return;
          console.error(err);
          showToast('Failed to bind wallet.', 'error');
          tonConnectUI.disconnect();
        }
      };
      bindWallet();
    }

    setPrevWalletAddress(walletAddress);

    return () => {
      isMounted = false;
    };
  }, [walletAddress, user?.telegram_id]);

  const handleConfirmRebind = async () => {
    setIsProcessing(true);
    try {
      const { data, error } = await saveWalletAddress(
        user?.telegram_id || '123456',
        pendingWallet,
        true
      );
      if (error) {
        showToast(error, 'error');
        tonConnectUI.disconnect();
      } else if (data) {
        showToast('Wallet updated and progress reset.', 'info');
        refreshUser();
      }
    } catch (err) {
      console.error(err);
      showToast('Failed to bind wallet.', 'error');
      tonConnectUI.disconnect();
    }
    setIsProcessing(false);
    setShowConfirmModal(false);
    setPendingWallet(null);
  };

  const handleCancelRebind = () => {
    tonConnectUI.disconnect();
    setShowConfirmModal(false);
    setPendingWallet(null);
  };

  if (!showConfirmModal) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-surface border border-border rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl p-6">
        <div className="w-11 h-11 bg-warning/10 border border-warning/25 rounded-2xl flex items-center justify-center mb-4 text-warning">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h3 className="font-display text-lg font-bold text-ink tracking-tight mb-2">
          Confirm Wallet Rebind
        </h3>
        <p className="text-xs text-ink-soft leading-relaxed mb-3">
          You already have a wallet linked:{' '}
          <span className="font-mono text-xs bg-surface-soft border border-border px-1.5 py-0.5 rounded text-ink">
            {oldWallet?.slice(0, 6)}...{oldWallet?.slice(-4)}
          </span>
        </p>
        <p className="text-xs text-warning leading-relaxed mb-4 p-3 rounded-2xl bg-warning/10 border border-warning/20">
          Connecting a new wallet resets your mining rig level and efficiency to zero. Your TASKY, DOGS, and GRAM balances remain intact.
        </p>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={handleCancelRebind}
            disabled={isProcessing}
            className="flex-1 py-3 px-4 rounded-2xl font-semibold text-xs bg-surface-soft border border-border text-ink-soft hover:text-ink transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmRebind}
            disabled={isProcessing}
            className="flex-1 py-3 px-4 rounded-2xl font-semibold text-xs bg-warning text-black hover:opacity-95 transition-opacity disabled:opacity-50"
          >
            {isProcessing ? 'Resetting...' : 'Yes, Rebind'}
          </button>
        </div>
      </div>
    </div>
  );
}
