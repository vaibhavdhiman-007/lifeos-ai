import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Loader2, Plus, Sparkles, Trash2, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { GlassStatCard, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import {
  createFinanceTransaction,
  deleteFinanceTransaction,
  upsertFinanceBudget,
} from '../lib/firestoreExtended';
import { formatCsvCell } from '../utils/analytics';
import { computeFinanceSummary, formatINR } from '../utils/productivity';
import { todayIsoDate } from '../utils/validation';

const CATEGORIES = ['Housing', 'Food', 'Transport', 'Software', 'Health', 'Education', 'Leisure', 'Salary', 'Freelance', 'Other'];

export const FinancePage: React.FC = () => {
  const { user, financeTransactions, setFinanceTransactions, financeBudgets, setFinanceBudgets, notify } = useApp();
  const [month, setMonth] = useState(() => todayIsoDate().slice(0, 7));
  const [txType, setTxType] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Food');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(todayIsoDate());

  const [budgetCat, setBudgetCat] = useState('Food');
  const [budgetLimit, setBudgetLimit] = useState('');
  const [insight, setInsight] = useState('');
  const [loadingInsight, setLoadingInsight] = useState(false);

  const summary = useMemo(
    () => computeFinanceSummary(financeTransactions, financeBudgets, month),
    [financeTransactions, financeBudgets, month]
  );

  const visibleTx = useMemo(
    () => financeTransactions.filter((t) => t.date.startsWith(month)).slice(0, 40),
    [financeTransactions, month]
  );

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!user || !Number.isFinite(num) || num <= 0) {
      notify('Enter a valid amount greater than 0.', 'error');
      return;
    }
    try {
      const id = await createFinanceTransaction(user.uid, {
        type: txType,
        amount: Number(num.toFixed(2)),
        category,
        description: description.trim() || category,
        date,
      });
      setFinanceTransactions((prev) => [{ id, type: txType, amount: Number(num.toFixed(2)), category, description: description.trim() || category, date }, ...prev]);
      setAmount('');
      setDescription('');
      notify('Transaction logged.', 'success');
    } catch {
      notify('Could not save transaction.', 'error');
    }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(budgetLimit);
    if (!user || !Number.isFinite(num) || num < 0) return;
    try {
      const id = await upsertFinanceBudget(user.uid, budgetCat, num);
      setFinanceBudgets((prev) => {
        const rest = prev.filter((b) => b.category !== budgetCat);
        return [...rest, { id, category: budgetCat, monthlyLimit: num }];
      });
      setBudgetLimit('');
      notify(`Updated ${budgetCat} budget.`, 'success');
    } catch {
      notify('Could not save budget.', 'error');
    }
  };

  const handleDeleteTx = async (id: string) => {
    if (!user) return;
    const snap = financeTransactions;
    setFinanceTransactions((prev) => prev.filter((t) => t.id !== id));
    await deleteFinanceTransaction(user.uid, id).catch(() => setFinanceTransactions(snap));
  };

  const handleExportCsv = () => {
    const header = ['Date', 'Type', 'Category', 'Description', 'Amount (INR)'].map(formatCsvCell).join(',');
    const rows = visibleTx.map((t) => [t.date, t.type, t.category, t.description, t.amount].map(formatCsvCell).join(','));
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifeos-finance-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleInsight = async () => {
    if (loadingInsight) return;
    setLoadingInsight(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/finance-insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          month,
          currency: 'INR',
          totalIncome: summary.totalIncome,
          totalExpenses: summary.totalExpenses,
          savingsRate: summary.savingsRate,
          categories: summary.byCategory.map((c) => ({ category: c.category, spent: c.spent, limit: c.limit })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate insights.');
      setInsight(String(json.insight || ''));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Insight failed.', 'error');
    } finally {
      setLoadingInsight(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Personal Finance"
        subtitle="Track monthly income, expenses, and category budgets with real-time cashflow analytics and AI recommendations."
        actions={
          <div className="flex items-center gap-2">
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Select month" className="os-input px-3 py-2 rounded-xl text-xs" />
            <button type="button" onClick={handleExportCsv} className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassStatCard label="Income" value={formatINR(summary.totalIncome)} icon={TrendingUp} tone="emerald" />
        <GlassStatCard label="Expenses" value={formatINR(summary.totalExpenses)} icon={TrendingDown} tone="rose" />
        <GlassStatCard label="Net Balance" value={formatINR(summary.netBalance)} icon={Wallet} tone="cyan" detailTone={summary.netBalance >= 0 ? 'positive' : 'warning'} />
        <GlassStatCard label="Savings Rate" value={`${summary.savingsRate}%`} icon={Sparkles} tone="violet" />
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-4 space-y-5">
          <form onSubmit={handleAddTx} className="os-card p-5 space-y-3">
            <h2 className="font-display text-base font-semibold">Log Transaction</h2>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl os-glass">
              <button type="button" onClick={() => setTxType('expense')} className={`py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${txType === 'expense' ? 'os-nav-active' : 'text-muted'}`}>Expense</button>
              <button type="button" onClick={() => setTxType('income')} className={`py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${txType === 'income' ? 'os-nav-active' : 'text-muted'}`}>Income</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (₹)" className="os-input px-3 py-2 rounded-xl text-sm" required />
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="os-input px-3 py-2 rounded-xl text-xs" required />
            </div>
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Transaction category" className="os-input w-full px-3 py-2 rounded-xl text-sm">
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" className="os-input w-full px-3 py-2 rounded-xl text-sm" />
            <button type="submit" className="os-btn-primary w-full py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4" /> Add Entry
            </button>
          </form>

          <form onSubmit={handleSaveBudget} className="os-card p-5 space-y-3">
            <h2 className="font-display text-base font-semibold">Set Monthly Budget</h2>
            <select value={budgetCat} onChange={(e) => setBudgetCat(e.target.value)} aria-label="Budget category" className="os-input w-full px-3 py-2 rounded-xl text-sm">
              {CATEGORIES.filter((c) => c !== 'Salary').map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input type="number" step="1" min="0" value={budgetLimit} onChange={(e) => setBudgetLimit(e.target.value)} placeholder="Monthly limit (₹)" className="os-input w-full px-3 py-2 rounded-xl text-sm" required />
            <button type="submit" className="os-btn-secondary w-full py-2 rounded-xl text-xs font-semibold cursor-pointer">Save Budget</button>
          </form>
        </section>

        <section className="lg:col-span-8 space-y-5">
          <div className="os-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold">Spending by Category</h2>
              <button type="button" onClick={handleInsight} disabled={loadingInsight} className="os-btn-secondary px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60">
                {loadingInsight ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-cyan-400" />}
                AI Budget Insight
              </button>
            </div>
            {insight && (
              <div className="p-4 rounded-2xl bg-violet-500/10 border border-violet-400/25 os-prose text-xs">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{insight}</ReactMarkdown>
              </div>
            )}
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.byCategory.filter((c) => c.spent > 0 || c.limit > 0)} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="category" stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis width={68} stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `₹${Number(v).toLocaleString('en-IN')}`} />
                  <Tooltip
                    formatter={(val) => formatINR(Number(val ?? 0))}
                    contentStyle={{ background: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: 12, color: 'var(--tooltip-text)' }}
                  />
                  <Bar dataKey="spent" name="Spent" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="limit" name="Budget" fill="#22d3ee" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2.5">
              {summary.byCategory.filter((c) => c.limit > 0).map((c) => (
                <div key={c.category} className="space-y-1">
                  <div className="flex justify-between text-xs font-mono tabular-nums">
                    <span>{c.category}</span>
                    <span className={c.pct > 100 ? 'text-rose-400 font-semibold' : 'text-muted'}>
                      {formatINR(c.spent)} / {formatINR(c.limit)} ({c.pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${c.pct > 100 ? 'bg-rose-500' : 'bg-gradient-to-r from-violet-500 to-cyan-400'}`}
                      style={{ width: `${Math.min(100, c.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="os-card p-5 space-y-3">
            <h2 className="font-display text-base font-semibold">Transactions ({visibleTx.length})</h2>
            {visibleTx.length === 0 ? (
              <p className="text-xs text-muted py-4">No transactions recorded for {month}.</p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {visibleTx.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{t.description}</div>
                      <div className="text-[11px] text-muted font-mono">{t.date} · {t.category}</div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className={`font-mono font-semibold tabular-nums ${t.type === 'income' ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {t.type === 'income' ? '+' : '-'}{formatINR(t.amount, 2)}
                      </span>
                      <button type="button" onClick={() => handleDeleteTx(t.id)} aria-label="Delete transaction" className="p-1 text-muted hover:text-rose-400 cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
