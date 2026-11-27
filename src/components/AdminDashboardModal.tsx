import React, { useState, useEffect } from 'react';
import {
  X,
  ShieldAlert,
  Server,
  Activity,
  Globe,
  Database,
  Key,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Users,
} from 'lucide-react';
import { getFirebaseIdToken } from '../services/firebase';

interface AdminDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AdminDashboardModal({ isOpen, onClose }: AdminDashboardModalProps) {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchAdminData = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getFirebaseIdToken();
      const resp = await fetch('/api/admin/usage', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(json.error || `Admin access denied (${resp.status})`);
      }
      setData(json);
    } catch (err: any) {
      setError(err?.message || 'Failed to load admin telemetry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void fetchAdminData();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 animate-fadeIn overflow-y-auto"
      onClick={onClose}
      data-testid="admin-dashboard-modal"
    >
      <div
        className="w-full max-w-3xl bg-white dark:bg-[#0b0f1c] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080b14] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-600/15 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Admin Telemetry & Tavily Usage Dashboard
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Secure server-side usage metrics, Tavily search credits, and provider health.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchAdminData()}
              disabled={loading}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer transition-colors"
              title="Refresh Stats"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {error && (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-900 text-red-800 dark:text-red-200 flex items-center gap-3">
              <AlertCircle className="w-5 h-5 shrink-0 text-red-600" />
              <div>
                <p className="font-bold">Access Denied or Error</p>
                <p className="text-[11px]">{error}</p>
              </div>
            </div>
          )}

          {loading && !data && (
            <div className="py-16 text-center text-slate-500 space-y-2">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-purple-600" />
              <p>Loading server telemetry...</p>
            </div>
          )}

          {data && (
            <>
              {/* Provider Health Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1220] space-y-2">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="font-semibold">Gemini API</span>
                    <Server className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="flex items-center gap-2">
                    {data.providerAvailability?.gemini ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                        <CheckCircle2 className="w-4 h-4" /> Configured & Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-amber-600 font-bold">
                        <AlertCircle className="w-4 h-4" /> API Key Missing
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1220] space-y-2">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="font-semibold">Tavily Search API</span>
                    <Globe className="w-4 h-4 text-blue-500" />
                  </div>
                  <div className="flex items-center gap-2">
                    {data.providerAvailability?.tavily ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                        <CheckCircle2 className="w-4 h-4" /> Connected & Ready
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-amber-600 font-bold">
                        <AlertCircle className="w-4 h-4" /> TAVILY_API_KEY Not Set
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1220] space-y-2">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="font-semibold">Supabase Storage</span>
                    <Database className="w-4 h-4 text-purple-500" />
                  </div>
                  <div className="flex items-center gap-2">
                    {data.providerAvailability?.supabase ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                        <CheckCircle2 className="w-4 h-4" /> Connected
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-slate-400 font-medium">
                        Local Disk Fallback
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Tavily Search Credits Card */}
              <div className="p-5 rounded-2xl border border-purple-200 dark:border-purple-900/60 bg-purple-50/40 dark:bg-purple-950/20 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                    <Globe className="w-4 h-4 text-purple-600" />
                    <span>Tavily Search Monthly Allowance & Credit Tracker</span>
                  </h3>
                  <span className="text-[10px] font-mono font-bold text-purple-700 dark:text-purple-300 bg-purple-100 dark:bg-purple-900/60 px-2.5 py-1 rounded-full">
                    Shared Allowance
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div className="p-3 rounded-xl bg-white dark:bg-[#0b0f1c] border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500 text-[10px]">Global Monthly Limit</p>
                    <p className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {data.tavily?.globalLimit || 800}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-white dark:bg-[#0b0f1c] border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500 text-[10px]">Credits Used</p>
                    <p className="text-lg font-extrabold text-purple-600 dark:text-purple-400 mt-0.5">
                      {data.tavily?.globalCreditsUsed || 0}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-white dark:bg-[#0b0f1c] border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500 text-[10px]">Remaining Global</p>
                    <p className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {data.tavily?.remainingGlobal ?? 800}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-white dark:bg-[#0b0f1c] border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500 text-[10px]">Failed Search Errors</p>
                    <p className="text-lg font-extrabold text-red-600 dark:text-red-400 mt-0.5">
                      {data.tavily?.failedSearchesCount || 0}
                    </p>
                  </div>
                </div>

                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span>Monthly Global Quota Utilization</span>
                    <span className="font-bold">
                      {Math.round(((data.tavily?.globalCreditsUsed || 0) / (data.tavily?.globalLimit || 800)) * 100)}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-purple-600 transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            ((data.tavily?.globalCreditsUsed || 0) / (data.tavily?.globalLimit || 800)) * 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 pt-1">
                    * Per-user limits enforce max 60 credits/month and 5 searches/day. Safety buffer of 200 credits reserved.
                  </p>
                </div>
              </div>

              <div className="text-[11px] text-slate-400 text-right">
                Authenticated Admin: <span className="font-mono text-slate-600 dark:text-slate-300">{data.admin}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
