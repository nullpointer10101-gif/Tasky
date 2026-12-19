import React, { useState, useEffect } from 'react';
import { showRewardedAd } from '../adUtils';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Clock,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Image as ImageIcon,
  AlertCircle,
  ShieldAlert,
  Twitter,
  Send,
  Globe,
  Youtube,
  Repeat,
  CheckSquare,
  Cpu,
  Zap,
  Bot,
  Video,
  Rocket,
  Gift,
  Flame,
  Coins,
  Sparkles,
  Gem,
  ChevronRight,
} from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import LoadingSpinner from '../components/LoadingSpinner';
import { getTasks, getMySubmissions, completeTask, getGramStatus, BACKEND_URL } from '../api';
import { useToast } from '../App';
import PromoCodeModal from '../components/PromoCodeModal';
import GramClaimModal from '../components/GramClaimModal';
import CyberReactorModal, { useReactorTimer } from '../components/CyberReactorModal';
import PromoteProjectModal from '../components/PromoteProjectModal';
import { initOfferwall, openOfferwall } from '../offerwall';

const IconRenderer = ({ name, ...props }) => {
  switch (name) {
    case 'Twitter':
      return <Twitter {...props} />;
    case 'Telegram':
      return <Send {...props} />;
    case 'Globe':
      return <Globe {...props} />;
    case 'Youtube':
      return <Youtube {...props} />;
    case 'Repeat':
      return <Repeat {...props} />;
    case 'Video':
      return <Video {...props} />;
    case 'Gem':
      return <Gem {...props} />;
    default:
      return <CheckSquare {...props} />;
  }
};

const getIconTone = (name, verificationType) => {
  if (verificationType === 'telegram_suffix') return 'bg-success-soft text-success border-success/25';
  if (verificationType === 'auto_ad') return 'bg-danger-soft text-danger border-danger/25';
  switch (name) {
    case 'Twitter':
      return 'bg-surface-soft text-ink border-border-strong';
    case 'Telegram':
      return 'bg-sky/10 text-sky border-sky/25';
    case 'Youtube':
      return 'bg-danger-soft text-danger border-danger/25';
    case 'Repeat':
      return 'bg-success-soft text-success border-success/25';
    default:
      return 'bg-brand-soft text-brand-ink border-brand/25';
  }
};

export default function Tasks({ user, refreshUser, navigate }) {
  const [activeTab, setActiveTab] = useState('available');
  const [placementCategory, setPlacementCategory] = useState('internal');
  const [tasks, setTasks] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTask, setSelectedTask] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedTask, setSubmittedTask] = useState(null);
  const [isPromoModalOpen, setIsPromoModalOpen] = useState(false);
  const [isGramModalOpen, setIsGramModalOpen] = useState(false);
  const [isReactorModalOpen, setIsReactorModalOpen] = useState(false);
  const [isPromoteModalOpen, setIsPromoteModalOpen] = useState(false);
  const [gramStatusData, setGramStatusData] = useState(null);
  const { showToast } = useToast();
  const reactorTimer = useReactorTimer();

  const [hasVisited, setHasVisited] = useState(false);
  const [proofData, setProofData] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [timerStarted, setTimerStarted] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const fetchData = async () => {
      try {
        setLoading(true);
        const [tasksRes, subsRes, gramRes] = await Promise.all([
          getTasks(user?.telegram_id || '123456'),
          getMySubmissions(user?.telegram_id || '123456'),
          getGramStatus(user?.telegram_id || '123456'),
        ]);
        if (!isMounted) return;
        if (tasksRes.data) {
          setTasks(
            tasksRes.data.filter(
              (t) => (!t.submission_status || t.submission_status === 'rejected') && t.verification_type !== 'gram_ad'
            )
          );
        }
        if (subsRes.data) setSubmissions(subsRes.data);
        if (gramRes.data) setGramStatusData(gramRes.data);
      } catch (err) {
        if (!isMounted) return;
        console.error('Tasks fetchData error:', err);
        showToast(err.message || 'Error loading tasks', 'error');
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    fetchData();
    return () => {
      isMounted = false;
    };
  }, [user]);

  useEffect(() => {
    if (user?.telegram_id) {
      initOfferwall(user.telegram_id, ({ amount }) => {
        if (amount) {
          showToast(`Offer completed! +${amount} TASKY credited.`, 'success');
        } else {
          showToast('Offer reward credited successfully!', 'success');
        }
        if (refreshUser) refreshUser();
        reloadData();
      });
    }
  }, [user?.telegram_id]);

  const reloadData = async () => {
    try {
      const [tasksRes, subsRes, gramRes] = await Promise.all([
        getTasks(user?.telegram_id || '123456'),
        getMySubmissions(user?.telegram_id || '123456'),
        getGramStatus(user?.telegram_id || '123456'),
      ]);
      if (tasksRes.data) {
        setTasks(
          tasksRes.data.filter(
            (t) => (!t.submission_status || t.submission_status === 'rejected') && t.verification_type !== 'gram_ad'
          )
        );
      }
      if (subsRes.data) setSubmissions(subsRes.data);
      if (gramRes.data) setGramStatusData(gramRes.data);
    } catch (err) {
      console.error('Tasks reloadData error:', err);
      showToast(err.message || 'Error reloading tasks', 'error');
    }
  };

  const handleSelectTask = (task) => {
    setSelectedTask(task);
    setHasVisited(!task.action_url);
    setProofData('');
    setCountdown(0);
    setTimerStarted(false);
  };

  const handleTaskAction = async () => {
    if (selectedTask?.action_url) {
      let finalUrl = selectedTask.action_url;

      if (finalUrl.includes('/latest')) {
        try {
          const channelParts = finalUrl.split('t.me/');
          if (channelParts.length > 1) {
            const channelName = channelParts[1].split('/')[0];
            const res = await fetch(`${BACKEND_URL}/api/tasks/latest-post?channel=${channelName}`);
            const data = await res.json();
            if (data.latestUrl) {
              finalUrl = data.latestUrl;
            }
          }
        } catch (e) {
          console.error('Failed to resolve latest post', e);
        }
      }

      if (selectedTask.title === 'Say GM in Community') {
        try {
          navigator.clipboard.writeText('GM');
          showToast('Copied "GM" to clipboard. Paste it in chat!', 'success');
        } catch (_) {}
      }

      window.open(finalUrl, '_blank');
      setHasVisited(true);
      if ((selectedTask.verification_type === 'timer_10s' || selectedTask.verification_type === 'auto_telegram') && !timerStarted) {
        setTimerStarted(true);
        setCountdown(10);
        const endTime = Date.now() + 10000;
        const interval = setInterval(() => {
          const remaining = Math.ceil((endTime - Date.now()) / 1000);
          if (remaining <= 0) {
            clearInterval(interval);
            setCountdown(0);
          } else {
            setCountdown(remaining);
          }
        }, 500);
      }
    }
  };

  const handleSubmitProof = async () => {
    try {
      setIsSubmitting(true);
      let proof_screenshot_url = null;
      let proof_url = null;

      if (selectedTask.verification_type === 'proof_screenshot' && proofData) {
        const formData = new FormData();
        formData.append('image', proofData);
        const imgRes = await fetch(`${BACKEND_URL}/api/upload`, {
          method: 'POST',
          body: formData,
        });
        const imgJson = await imgRes.json();
        if (imgJson.success) {
          proof_screenshot_url = imgJson.url;
        } else {
          showToast('Failed to upload image', 'error');
          setIsSubmitting(false);
          return;
        }
      } else if (selectedTask.verification_type === 'proof_url' || selectedTask.verification_type === 'proof_username') {
        proof_url = proofData;
      }

      if (selectedTask.verification_type === 'auto_ad') {
        if (selectedTask.last_ad_time) {
          const secondsSinceLastAd = (Date.now() - new Date(selectedTask.last_ad_time).getTime()) / 1000;
          if (secondsSinceLastAd < 4) {
            const timeLeft = Math.ceil(4 - secondsSinceLastAd);
            showToast(`Please wait ${timeLeft} seconds before watching another ad.`, 'error');
            setIsSubmitting(false);
            return;
          }
        }

        const adResult = await showRewardedAd('tasks');
        if (!adResult.success) {
          showToast(adResult.error || 'You must watch the entire ad to get the reward.', 'error');
          setIsSubmitting(false);
          return;
        }
      }

      const activeTask = selectedTask;
      const tgUser = window?.Telegram?.WebApp?.initDataUnsafe?.user || {
        first_name: user?.first_name,
        username: user?.username,
      };
      const res = await completeTask(user?.telegram_id, activeTask.id, proof_screenshot_url, proof_url, tgUser);
      setIsSubmitting(false);

      if (res.data) {
        const isAutoApproved = [
          'auto_telegram',
          'auto_referral',
          'none',
          'auto_ad',
          'timer_10s',
          'telegram_suffix',
        ].includes(activeTask.verification_type);

        if (activeTask.verification_type === 'auto_ad') {
          setTasks((prev) =>
            prev.map((t) => {
              if (t.id !== activeTask.id) return t;
              const match = (t.subtitle || '').match(/^(\d+)\/60/);
              const current = match ? parseInt(match[1], 10) + 1 : 1;
              return {
                ...t,
                subtitle: `${current}/60 completed in last 24h.`,
                last_ad_time: new Date().toISOString(),
              };
            })
          );
          const dogsEarned = res.data.dogs_earned ?? (activeTask.reward_dogs != null ? parseFloat(activeTask.reward_dogs) : 10);
          showToast(`Ad watched! +${dogsEarned} DOGS 🦴`, 'success');
        } else {
          const updatedTask = {
            ...activeTask,
            status: res.data.status || (isAutoApproved ? 'approved' : 'pending'),
            submitted_at: new Date().toISOString(),
          };
          setTasks((prev) => prev.filter((t) => t.id !== activeTask.id));
          setSubmissions((prev) => [updatedTask, ...prev]);
          if (res.data.status === 'approved' || isAutoApproved) {
            const dogsEarned = res.data.dogs_earned ?? (activeTask.reward_dogs != null ? parseFloat(activeTask.reward_dogs) : 10);
            if (parseFloat(activeTask.reward_gram || 0) > 0 && dogsEarned > 0) {
              showToast(`Verified! +${dogsEarned} DOGS 🦴 & +${activeTask.reward_gram} GRAM 💎`, 'success');
            } else if (parseFloat(activeTask.reward_gram || 0) > 0) {
              showToast(`Verified! +${activeTask.reward_gram} GRAM 💎`, 'success');
            } else {
              showToast(`Verified! +${dogsEarned} DOGS 🦴`, 'success');
            }
          } else {
            setSubmittedTask(activeTask);
          }
        }

        setSelectedTask(null);
        reloadData();
        refreshUser();
      } else {
        showToast(res.error || 'Failed to submit', 'error');
      }
    } catch (err) {
      console.error('handleSubmitProof error:', err);
      setIsSubmitting(false);
      showToast(err.message || 'Error submitting proof', 'error');
    }
  };

  if (loading && tasks.length === 0) {
    return <LoadingSpinner rows={4} cardHeight="h-20" />;
  }

  const filteredTasks = tasks
    .filter((t) => (t.category || 'internal') === placementCategory)
    .sort((a, b) => {
      if (a.verification_type === 'auto_ad' && b.verification_type !== 'auto_ad') return -1;
      if (b.verification_type === 'auto_ad' && a.verification_type !== 'auto_ad') return 1;
      return 0;
    });

  return (
    <>
      <div className="p-4 md:p-6 space-y-4 pb-24 md:pb-10">
        {/* Workspace Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-ink">
              Mission Board
            </span>
            <h1 className="font-display text-2xl font-bold text-ink tracking-tight mt-0.5">
              Tasks &amp; Bounties
            </h1>
            <p className="text-xs text-ink-soft mt-0.5">
              Every completed mission pays <span className="font-semibold text-ink">+10 DOGS 🦴</span>. Non-YouTube manual proofs auto-clear in 1h.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="bg-surface border border-border rounded-xl px-3 py-1.5 text-xs font-medium text-ink-soft tabular-nums">
              Available: <strong className="text-ink font-mono">{tasks.length}</strong>
            </div>
            <div className="bg-surface border border-border rounded-xl px-3 py-1.5 text-xs font-medium text-ink-soft tabular-nums">
              History: <strong className="text-ink font-mono">{submissions.length}</strong>
            </div>
          </div>
        </div>

        {/* Highlighted Utility Row (Reactor + Bounty Code) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {!reactorTimer.isExpired && (
            <button
              type="button"
              onClick={() => setIsReactorModalOpen(true)}
              className="bg-surface hover:bg-surface-soft/70 border border-border hover:border-sky/40 rounded-2xl p-4 text-left transition-all flex items-center justify-between gap-3 shadow-soft"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-sky/10 border border-sky/25 flex items-center justify-center text-sky shrink-0">
                  <Zap size={18} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-ink">Cyber Ad Reactor</span>
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky/10 text-sky tabular-nums">
                      {reactorTimer.formatted}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-soft truncate mt-0.5">
                    1,000 Ads &rarr; 2.00 GRAM + 20K TASKY
                  </p>
                </div>
              </div>
              <ChevronRight size={16} className="text-ink-faint shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsPromoModalOpen(true)}
            className={`bg-surface hover:bg-surface-soft/70 border border-border hover:border-brand/40 rounded-2xl p-4 text-left transition-all flex items-center justify-between gap-3 shadow-soft ${
              reactorTimer.isExpired ? 'md:col-span-2' : ''
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand-ink shrink-0">
                <Gift size={18} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-ink">Redeem Bounty Code</span>
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-success-soft text-success">
                    +50 DOGS
                  </span>
                </div>
                <p className="text-[11px] text-ink-soft truncate mt-0.5">
                  Claim today&apos;s secret channel drop code
                </p>
              </div>
            </div>
            <ChevronRight size={16} className="text-ink-faint shrink-0" />
          </button>
        </div>

        {/* Segmented Tab Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-xl bg-surface-soft border border-border w-full sm:w-auto">
            {[
              { id: 'available', label: `Missions (${tasks.length})` },
              { id: 'submissions', label: `History (${submissions.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === tab.id
                    ? 'bg-surface text-ink shadow-sm border border-border'
                    : 'text-ink-soft hover:text-ink border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'available' && (
            <div className="inline-flex p-1 rounded-xl bg-surface-soft border border-border w-full sm:w-auto">
              {[
                { id: 'internal', label: 'Tasky Missions' },
                { id: 'partner', label: 'Partner Promos' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setPlacementCategory(cat.id)}
                  className={`flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
                    placementCategory === cat.id
                      ? 'bg-brand text-white shadow-sm'
                      : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Main Workspace List */}
        {activeTab === 'available' ? (
          <div className="space-y-4">
            {/* Featured Category Banner */}
            {placementCategory === 'internal' && (
              <button
                type="button"
                onClick={() => navigate('gram')}
                className="w-full bg-surface hover:bg-surface-soft/70 border border-border hover:border-warning/40 rounded-2xl p-4 flex items-center justify-between gap-3 text-left transition-all shadow-soft"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-warning-soft border border-warning/25 flex items-center justify-center text-warning shrink-0">
                    <Coins size={20} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-ink truncate">Gram Daily Quest</h3>
                      {gramStatusData?.ads_watched_today >= (gramStatusData?.total_required_ads || 50) &&
                        !gramStatusData?.claimed_in_last_24h && (
                          <span className="w-2 h-2 rounded-full bg-success" />
                        )}
                    </div>
                    <p className="text-xs text-ink-soft truncate mt-0.5 tabular-nums">
                      {gramStatusData
                        ? `${gramStatusData.ads_watched_today}/${gramStatusData.total_required_ads || 50} ads watched today`
                        : 'Watch 50 quick ads to claim 0.02 GRAM daily'}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs font-bold px-3 py-1.5 rounded-xl bg-warning-soft text-warning border border-warning/25 shrink-0">
                  +0.02 GRAM
                </span>
              </button>
            )}

            {placementCategory === 'partner' && (
              <button
                type="button"
                onClick={async () => {
                  showToast('Opening GigaPub Offerwall...', 'info');
                  const opened = await openOfferwall(user?.telegram_id);
                  if (!opened) {
                    showToast('Could not open Offerwall. Please try again.', 'error');
                  }
                }}
                className="w-full bg-surface hover:bg-surface-soft/70 border border-border hover:border-brand/40 rounded-2xl p-4 flex items-center justify-between gap-3 text-left transition-all shadow-soft"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand-ink shrink-0">
                    <Sparkles size={20} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-ink truncate">GigaPub Offerwall</h3>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-warning-soft text-warning">
                        High Yield
                      </span>
                    </div>
                    <p className="text-xs text-ink-soft truncate mt-0.5">
                      App trials, surveys &amp; partner subscriptions
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand text-white text-xs font-semibold shrink-0">
                  Open <ExternalLink size={12} />
                </span>
              </button>
            )}

            {/* Task Grid */}
            {tasks.length === 0 ? (
              <EmptyState title="All missions completed" message="You have completed every available mission for now." />
            ) : filteredTasks.length === 0 ? (
              <EmptyState title="No missions in this tab" message="Switch categories or check back soon for new drops." />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredTasks.map((task) => {
                  const dogsAmt = task.reward_dogs != null ? parseFloat(task.reward_dogs) : 10;
                  const gramAmt = parseFloat(task.reward_gram || 0);
                  return (
                    <motion.button
                      key={task.id}
                      type="button"
                      whileTap={{ scale: 0.99 }}
                      onClick={() => handleSelectTask(task)}
                      className="bg-surface hover:bg-surface-soft/70 border border-border hover:border-border-strong rounded-2xl p-4 flex items-center justify-between gap-3 text-left transition-all shadow-soft"
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div
                          className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 relative ${getIconTone(
                            task.icon,
                            task.verification_type
                          )}`}
                        >
                          <IconRenderer
                            name={task.verification_type === 'telegram_suffix' ? 'Gem' : task.icon}
                            size={19}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="font-bold text-sm text-ink truncate">{task.title}</h3>
                            {task.x_subtype === 'follow' && (
                              <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-brand-soft text-brand-ink">
                                Follow
                              </span>
                            )}
                            {task.x_subtype === 'repost' && (
                              <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-success-soft text-success">
                                Repost
                              </span>
                            )}
                            {task.verification_type === 'telegram_suffix' && (
                              <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-success-soft text-success">
                                GRAM Bonus
                              </span>
                            )}
                            {task.verification_type === 'auto_ad' && (
                              <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-danger-soft text-danger">
                                Daily Cap 60
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-ink-soft truncate mt-0.5">{task.subtitle}</p>
                        </div>
                      </div>

                      <div className="shrink-0 flex flex-col items-end gap-1">
                        <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-success-soft text-success border border-success/20 whitespace-nowrap tabular-nums">
                          +{dogsAmt} DOGS 🦴
                        </span>
                        {gramAmt > 0 && (
                          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky/10 text-sky whitespace-nowrap tabular-nums">
                            +{gramAmt} GRAM
                          </span>
                        )}
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}

            {/* Promote Your Project CTA (Partner Tab) */}
            {placementCategory === 'partner' && (
              <Card
                interactive
                onClick={() => setIsPromoteModalOpen(true)}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand-ink shrink-0">
                    <Rocket size={20} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-sm text-ink">Promote Your Project</h3>
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-warning-soft text-warning">
                        1.00 GRAM
                      </span>
                    </div>
                    <p className="text-xs text-ink-soft mt-0.5">
                      List your channel, bot, or X campaign to reach active Tasky members.
                    </p>
                  </div>
                </div>
                <Button variant="primary" size="sm" className="shrink-0">
                  Create Campaign
                </Button>
              </Card>
            )}
          </div>
        ) : submissions.length === 0 ? (
          <EmptyState title="No submissions yet" message="Complete a mission to track verification status here." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {submissions.map((sub) => {
              const dogsAmt = sub.reward_dogs != null ? parseFloat(sub.reward_dogs) : 10;
              const gramAmt = parseFloat(sub.reward_gram || 0);
              return (
                <Card key={sub.id} className="flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft shrink-0">
                    <IconRenderer name={sub.verification_type === 'telegram_suffix' ? 'Gem' : sub.icon} size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-start gap-2 mb-1">
                      <h3 className="font-bold text-sm text-ink truncate">{sub.title}</h3>
                      <span className="font-mono text-xs font-bold text-success whitespace-nowrap tabular-nums">
                        {gramAmt > 0 ? `+${dogsAmt} DOGS • +${gramAmt} GRAM` : `+${dogsAmt} DOGS 🦴`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {sub.status === 'pending' && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 bg-warning-soft text-warning rounded-full font-semibold">
                          <Clock size={10} /> Pending Review
                        </span>
                      )}
                      {sub.status === 'approved' && sub.approved_by === 'admin' && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 bg-success-soft text-success rounded-full font-semibold">
                          <CheckCircle2 size={10} /> Admin Approved
                        </span>
                      )}
                      {sub.status === 'approved' && sub.approved_by === 'ai' && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 bg-brand-soft text-brand-ink rounded-full font-semibold">
                          <Bot size={10} /> Auto Approved
                        </span>
                      )}
                      {sub.status === 'approved' && sub.approved_by === 'auto' && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 bg-brand-soft text-brand-ink rounded-full font-semibold">
                          <Zap size={10} /> Auto Verified
                        </span>
                      )}
                      {sub.status === 'approved' && !sub.approved_by && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 bg-success-soft text-success rounded-full font-semibold">
                          <CheckCircle2 size={10} /> Approved
                        </span>
                      )}
                      {sub.status === 'rejected' && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 bg-danger-soft text-danger rounded-full font-semibold">
                          <XCircle size={10} /> Rejected
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-ink-faint">
                        {new Date(sub.submitted_at).toLocaleDateString()}
                      </span>
                    </div>
                    {sub.status === 'rejected' && sub.rejection_reason && (
                      <p className="text-xs text-danger mt-1">
                        Reason: {sub.rejection_reason === 'stealth_rejection' ? 'Verification failed' : sub.rejection_reason}
                      </p>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Task Detail Modal / Sheet */}
      {createPortal(
        <AnimatePresence>
          {selectedTask && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/65 backdrop-blur-sm z-[60]"
                onClick={() => setSelectedTask(null)}
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 360 }}
                className="fixed bottom-0 left-0 right-0 md:bottom-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:max-w-lg md:rounded-3xl bg-surface rounded-t-3xl border border-border-strong p-6 pb-10 md:pb-6 z-[70] shadow-float max-h-[90vh] overflow-y-auto"
              >
                <div className="w-12 h-1.5 bg-surface-soft rounded-full mx-auto mb-5 md:hidden" />

                <div className="flex justify-between items-start gap-3 mb-5">
                  <div>
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-soft">
                      Mission Briefing
                    </span>
                    <h2 className="font-display text-xl font-bold text-ink leading-tight mt-0.5">
                      {selectedTask.title}
                    </h2>
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-success-soft border border-success/25 shrink-0">
                    <span className="font-mono text-xs font-bold text-success whitespace-nowrap">
                      {parseFloat(selectedTask.reward_gram || 0) > 0
                        ? `+${selectedTask.reward_dogs != null ? parseFloat(selectedTask.reward_dogs) : 10} DOGS & +${selectedTask.reward_gram} GRAM`
                        : `+${selectedTask.reward_dogs != null ? parseFloat(selectedTask.reward_dogs) : 10} DOGS 🦴`}
                    </span>
                  </div>
                </div>

                <div className="mb-5">
                  {selectedTask.subtitle.includes('Rules:') ? (
                    <>
                      <p className="text-ink-soft text-sm mb-3">{selectedTask.subtitle.split('Rules:')[0]}</p>
                      <div className="bg-surface-soft p-4 rounded-2xl border border-border">
                        <p className="text-xs font-bold text-ink mb-3 uppercase tracking-wider flex items-center gap-2">
                          <CheckCircle2 size={15} className="text-brand" /> Required Rules
                        </p>
                        <ul className="space-y-2.5">
                          {selectedTask.subtitle
                            .split('Rules:')[1]
                            .split(',')
                            .map((rule, idx) => {
                              let cleanRule = rule.trim();
                              if (cleanRule.startsWith('and ')) cleanRule = cleanRule.substring(4);
                              return (
                                <li key={idx} className="flex items-start gap-2.5 text-xs text-ink-soft">
                                  <span className="w-1.5 h-1.5 rounded-full bg-brand mt-1.5 shrink-0" />
                                  <span className="leading-relaxed">{cleanRule}</span>
                                </li>
                              );
                            })}
                        </ul>
                      </div>
                    </>
                  ) : (
                    <p className="text-ink-soft text-sm leading-relaxed">{selectedTask.subtitle}</p>
                  )}

                  {selectedTask.verification_type === 'auto_ad' && (
                    <div className="bg-surface-soft p-4 rounded-2xl border border-border mt-4">
                      <p className="text-xs font-bold text-ink mb-2.5 uppercase tracking-wider flex items-center gap-2">
                        <AlertCircle size={15} className="text-brand" /> Required Rules
                      </p>
                      <ul className="space-y-2 text-xs text-ink-soft">
                        <li>• Watch the entire ad to receive credit.</li>
                        <li>• Closing or skipping early cancels the reward.</li>
                        <li>
                          • Daily limit: 60 ads per 24 hours ({selectedTask.reward_dogs != null ? parseFloat(selectedTask.reward_dogs) : 10} DOGS per ad).
                        </li>
                      </ul>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  {selectedTask.type !== 'bounty' && selectedTask.action_url && (
                    <Button variant="secondary" className="w-full justify-between" onClick={handleTaskAction}>
                      <span>
                        {selectedTask.x_subtype === 'follow'
                          ? 'Follow on X'
                          : selectedTask.x_subtype === 'repost'
                          ? 'View Post to Repost'
                          : 'Open Mission Link'}
                      </span>
                      <ExternalLink size={16} />
                    </Button>
                  )}

                  {!hasVisited && selectedTask.type !== 'bounty' && selectedTask.action_url ? (
                    <div className="bg-surface-soft border border-border p-4 rounded-xl space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle size={15} className="text-warning shrink-0 mt-0.5" />
                        <p className="text-xs text-ink-soft leading-relaxed">
                          <strong className="text-ink">Action Required:</strong> Open the mission link above before submitting verification.
                        </p>
                      </div>
                      <div className="flex items-start gap-2">
                        <ShieldAlert size={15} className="text-danger shrink-0 mt-0.5" />
                        <p className="text-xs text-ink-soft leading-relaxed">
                          <strong className="text-danger">Integrity Check:</strong> Invalid or fake proofs lead to rejection.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {selectedTask.verification_type === 'telegram_suffix' && (
                        <div className="bg-surface-soft border border-border rounded-2xl p-4 space-y-3">
                          <p className="text-xs font-bold text-ink uppercase tracking-wider flex items-center gap-2">
                            <Bot size={15} className="text-brand" /> Instructions
                          </p>
                          <div className="text-xs text-ink-soft space-y-2 leading-relaxed">
                            <p>1. Copy the official suffix:</p>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText('| Tasky 🐾');
                                showToast('Suffix copied to clipboard!');
                              }}
                              className="px-3 py-2 bg-brand-soft text-brand-ink border border-brand/25 rounded-xl font-mono text-xs font-bold flex items-center gap-2"
                            >
                              <span>| Tasky 🐾</span>
                              <span className="opacity-70">(Copy)</span>
                            </button>
                            <p>
                              2. Open Telegram Settings &rarr; Edit Name &rarr; paste <strong>| Tasky 🐾</strong> at the end.
                            </p>
                            <p>3. Tap Verify Suffix below.</p>
                          </div>
                          <div className="bg-danger-soft border border-danger/25 rounded-xl p-3 flex gap-2">
                            <AlertCircle size={15} className="text-danger shrink-0 mt-0.5" />
                            <p className="text-[11px] text-danger font-medium leading-normal">
                              Removing the suffix after verification violates terms and rejects GRAM payouts.
                            </p>
                          </div>
                        </div>
                      )}

                      {selectedTask.verification_type === 'proof_screenshot' && (
                        <label className="block border-2 border-dashed border-border-strong rounded-xl p-5 text-center cursor-pointer hover:bg-surface-soft transition-colors">
                          {proofData ? (
                            <span className="text-xs text-success font-bold block">Screenshot Selected ✓</span>
                          ) : (
                            <>
                              <ImageIcon size={22} className="mx-auto text-ink-faint mb-2" />
                              <span className="text-xs font-medium text-ink-soft">Upload Screenshot Proof</span>
                            </>
                          )}
                          <input
                            type="file"
                            className="hidden"
                            accept="image/*"
                            onChange={(e) => setProofData(e.target.files[0])}
                          />
                        </label>
                      )}

                      {selectedTask.verification_type === 'proof_url' && (
                        <input
                          type="url"
                          placeholder={
                            selectedTask.title.toLowerCase().includes('retweet') ||
                            selectedTask.title.toLowerCase().includes('repost') ||
                            selectedTask.action_url?.toLowerCase().includes('x.com') ||
                            selectedTask.action_url?.toLowerCase().includes('twitter.com')
                              ? 'Paste your Retweet/Repost link'
                              : selectedTask.title.toLowerCase().includes('youtube') ||
                                selectedTask.action_url?.toLowerCase().includes('youtube.com')
                              ? 'Paste your YouTube link'
                              : 'Paste your proof URL'
                          }
                          value={proofData}
                          onChange={(e) => setProofData(e.target.value)}
                          className="w-full bg-surface-soft border border-border rounded-xl px-4 py-3 text-sm text-ink focus:outline-none focus:border-brand transition-colors"
                        />
                      )}

                      {selectedTask.verification_type === 'proof_username' && (
                        <input
                          type="text"
                          placeholder="Enter X (Twitter) username (e.g. @janedoe)"
                          value={proofData}
                          onChange={(e) => setProofData(e.target.value)}
                          className="w-full bg-surface-soft border border-border rounded-xl px-4 py-3 text-sm text-ink focus:outline-none focus:border-brand transition-colors"
                        />
                      )}

                      {selectedTask.verification_type === 'telegram_suffix' ? (
                        <Button onClick={handleSubmitProof} disabled={isSubmitting} className="w-full">
                          {isSubmitting ? 'Verifying...' : 'Verify Suffix'}
                        </Button>
                      ) : (
                        <Button
                          onClick={handleSubmitProof}
                          disabled={
                            isSubmitting ||
                            (selectedTask.verification_type === 'auto_referral' && (user?.valid_referrals || 0) < 5) ||
                            (selectedTask.verification_type === 'proof_screenshot' && !proofData && !hasVisited) ||
                            ((selectedTask.verification_type === 'proof_url' ||
                              selectedTask.verification_type === 'proof_username') &&
                              !proofData) ||
                            ((selectedTask.verification_type === 'timer_10s' ||
                              selectedTask.verification_type === 'auto_telegram') &&
                              (!timerStarted || countdown > 0))
                          }
                          className="w-full"
                        >
                          {isSubmitting
                            ? 'Submitting...'
                            : selectedTask.verification_type === 'auto_referral'
                            ? user?.valid_referrals >= 5
                              ? 'Claim Reward'
                              : `${user?.valid_referrals || 0} / 5 Friends Invited`
                            : selectedTask.verification_type === 'auto_ad'
                            ? 'Watch Ad'
                            : selectedTask.verification_type === 'timer_10s' ||
                              selectedTask.verification_type === 'auto_telegram'
                            ? countdown > 0
                              ? `Wait ${countdown}s...`
                              : !timerStarted
                              ? 'Open Link First'
                              : 'Claim Reward'
                            : selectedTask.verification_type === 'none'
                            ? 'Complete Task'
                            : 'Submit Proof'}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Submission Confirmation Dialog */}
      {createPortal(
        <AnimatePresence>
          {submittedTask && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
              onClick={() => setSubmittedTask(null)}
            >
              <motion.div
                initial={{ scale: 0.94, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.94, opacity: 0 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm bg-surface border border-border-strong rounded-3xl p-6 shadow-float"
              >
                <div className="w-12 h-12 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand-ink mx-auto mb-4">
                  <Cpu size={22} />
                </div>

                <h2 className="text-center font-display text-lg font-bold text-ink mb-1">
                  Proof Submitted
                </h2>
                <p className="text-center text-xs text-ink-soft mb-4">
                  Queued for verification (non-YouTube tasks auto-approve in 1 hour).
                </p>

                <div className="flex items-center justify-between gap-2 bg-surface-soft border border-border rounded-xl px-3.5 py-2.5 mb-5">
                  <span className="text-xs font-semibold text-ink truncate">{submittedTask.title}</span>
                  <span className="font-mono text-xs font-bold text-success shrink-0">
                    +{submittedTask.reward_dogs != null ? parseFloat(submittedTask.reward_dogs) : 10} DOGS 🦴
                  </span>
                </div>

                <Button variant="primary" className="w-full" onClick={() => setSubmittedTask(null)}>
                  Done
                </Button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      <PromoCodeModal
        isOpen={isPromoModalOpen}
        onClose={() => setIsPromoModalOpen(false)}
        onRedeemSuccess={() => refreshUser()}
        user={user}
      />

      <GramClaimModal
        isOpen={isGramModalOpen}
        onClose={() => setIsGramModalOpen(false)}
        user={user}
        onClaimSuccess={() => reloadData()}
      />

      <CyberReactorModal
        isOpen={isReactorModalOpen}
        onClose={() => {
          setIsReactorModalOpen(false);
          refreshUser && refreshUser();
          reloadData && reloadData();
        }}
        user={user}
      />

      <PromoteProjectModal
        isOpen={isPromoteModalOpen}
        onClose={() => setIsPromoteModalOpen(false)}
        user={user}
        onSuccess={() => {
          refreshUser();
          reloadData();
        }}
      />
    </>
  );
}
