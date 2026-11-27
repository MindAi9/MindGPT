import React, { useState } from 'react';
import {
  X,
  Check,
  Sparkles,
  ShieldCheck,
  Zap,
  Lock,
  Clock,
  Bell,
  CheckCircle2,
} from 'lucide-react';
import {
  PLANS_CATALOG,
  PAID_PLAN_IDS,
  PaidPlanId,
} from '../shared/entitlements';
import { useAuth } from '../contexts/AuthContext';

interface PremiumModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFocusPlan?: PaidPlanId | null;
}

export function PremiumModal({
  isOpen,
  onClose,
  initialFocusPlan,
}: PremiumModalProps) {
  const { entitlement } = useAuth();
  const [notifiedPlan, setNotifiedPlan] = useState<string | null>(null);

  if (!isOpen) return null;

  const activePlanId = entitlement?.effectivePlanId || 'free';

  const handleComingSoonClick = (planName: string) => {
    setNotifiedPlan(planName);
    setTimeout(() => {
      setNotifiedPlan(null);
    }, 4000);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5 animate-fadeIn overflow-y-auto"
      onClick={onClose}
      data-testid="premium-plans-modal"
    >
      <div
        className="w-full max-w-5xl bg-white dark:bg-[#0b0f1c] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#080b14] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-purple-600 dark:text-purple-400">
              <span className="inline-flex items-center gap-1 bg-purple-100 dark:bg-purple-950/60 px-2.5 py-0.5 rounded-full border border-purple-200 dark:border-purple-800">
                <Sparkles className="w-3.5 h-3.5" />
                <span>MindGPT Premium · Coming Soon</span>
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-600 dark:text-slate-300">No Payment Required</span>
            </div>
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white mt-0.5">
              Subscription Plans & Coming Soon Upgrade
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-testid="premium-modal-close"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Close Premium Plans"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 text-xs">
          {/* Notification Banner when Coming Soon clicked */}
          {notifiedPlan && (
            <div className="p-3.5 rounded-2xl border border-purple-300 dark:border-purple-700/60 bg-purple-50 dark:bg-purple-950/30 flex items-center gap-3 text-purple-900 dark:text-purple-200 animate-fadeIn">
              <CheckCircle2 className="w-5 h-5 text-purple-600 dark:text-purple-400 shrink-0" />
              <div>
                <p className="font-bold">You are on the priority notification list for {notifiedPlan}!</p>
                <p className="text-[11px] opacity-90">
                  MindGPT Premium subscriptions are launching soon. You can continue using MindGPT Free with high-speed AI chat and image generation right now.
                </p>
              </div>
            </div>
          )}

          {/* Intro Banner */}
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080b14] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="font-extrabold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                <Zap className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span>Unlock Full MindGPT Potential — Launching Soon</span>
              </p>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                Explore our upcoming Starter, Pro, and Elite tiers designed for heavy developers, creators, and students. All paid tiers currently display <span className="font-bold text-purple-600 dark:text-purple-400">Coming Soon</span> with zero payment required.
              </p>
            </div>
            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 bg-white dark:bg-[#0d1220] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800">
              Current Plan: <span className="text-purple-600 dark:text-purple-400 font-bold">{entitlement?.planName || 'MindGPT Free'}</span>
            </div>
          </div>

          {/* 3 Paid Plan Tier Cards + Free */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {PAID_PLAN_IDS.map((pid) => {
              const plan = PLANS_CATALOG[pid];
              const isHighlighted = initialFocusPlan ? initialFocusPlan === pid : pid === 'pro';

              return (
                <div
                  key={pid}
                  data-testid={`plan-card-${pid}`}
                  className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors relative overflow-hidden ${
                    isHighlighted
                      ? 'border-purple-500 bg-purple-50/30 dark:bg-purple-950/20 shadow-lg'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1220]'
                  }`}
                >
                  {/* Coming Soon Ribbon */}
                  <div className="absolute top-3 right-3 bg-purple-600 text-white text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider shadow-sm">
                    Coming Soon
                  </div>

                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold tracking-wide uppercase text-purple-600 dark:text-purple-400">
                        {plan.name}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        {plan.badge}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                          ₹{plan.regularPriceInr}
                        </span>
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          / 30 days
                        </span>
                      </div>
                      <p className="text-[11px] text-purple-600 dark:text-purple-400 font-semibold mt-1">
                        Introductory ₹1 offer on launch day
                      </p>
                    </div>

                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {plan.tagline}
                    </p>

                    <ul className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-200">
                          <Check className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => handleComingSoonClick(plan.name)}
                      data-testid={`select-plan-btn-${pid}`}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap bg-purple-600 hover:bg-purple-500 text-white cursor-pointer shadow-md"
                    >
                      <Clock className="w-4 h-4" />
                      <span>Coming Soon · Join Waitlist</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Comparison Table */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#080b14] border-b border-slate-200 dark:border-slate-800 font-bold text-slate-800 dark:text-slate-200">
              Plan Limits & Feature Comparison
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Capability</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Free</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Starter</th>
                    <th className="py-2.5 px-3 font-semibold text-right text-purple-600 dark:text-purple-400">
                      Pro
                    </th>
                    <th className="py-2.5 px-4 font-semibold text-right">Elite</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                      Daily AI Chat Messages
                    </td>
                    <td className="py-2.5 px-3 text-right">25</td>
                    <td className="py-2.5 px-3 text-right">120</td>
                    <td className="py-2.5 px-3 text-right font-semibold">400</td>
                    <td className="py-2.5 px-4 text-right font-semibold">1,500</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                      Daily AI Images & Edits
                    </td>
                    <td className="py-2.5 px-3 text-right">3</td>
                    <td className="py-2.5 px-3 text-right">15</td>
                    <td className="py-2.5 px-3 text-right font-semibold">50</td>
                    <td className="py-2.5 px-4 text-right font-semibold">200</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                      Mind Turbo One
                    </td>
                    <td className="py-2.5 px-3 text-right">Included</td>
                    <td className="py-2.5 px-3 text-right">Included</td>
                    <td className="py-2.5 px-3 text-right">Included</td>
                    <td className="py-2.5 px-4 text-right">Included</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                      Mind Advanced Reasoning 4.0
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                    <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                    <td className="py-2.5 px-3 text-right text-purple-600 dark:text-purple-400 font-semibold">
                      Coming Soon
                    </td>
                    <td className="py-2.5 px-4 text-right text-purple-600 dark:text-purple-400 font-semibold">
                      Coming Soon
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                      Status
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-600 font-semibold">Active</td>
                    <td className="py-2.5 px-3 text-right text-purple-600 font-semibold">Coming Soon</td>
                    <td className="py-2.5 px-3 text-right text-purple-600 font-semibold">Coming Soon</td>
                    <td className="py-2.5 px-4 text-right text-purple-600 font-semibold">Coming Soon</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
