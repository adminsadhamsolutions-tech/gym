import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaFileExcel } from 'react-icons/fa';
import axios from '../api/axiosConfig';
import Layout from '../components/layout/Layout';
import Loader from '../components/ui/Loader';
import Alert from '../components/ui/Alert';
import Pagination from '../components/ui/Pagination';

const dateOnly = (value) => String(value || '').slice(0, 10);
const formatDate = (value) => value ? new Date(`${dateOnly(value)}T00:00:00`).toLocaleDateString('en-IN') : '—';
const isoDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const Reports = () => {
  const [members, setMembers] = useState([]);
  const [payments, setPayments] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [period, setPeriod] = useState('this_month');
  const [startDate, setStartDate] = useState(`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`);
  const [endDate, setEndDate] = useState(isoDate(new Date()));
  const [sortBy, setSortBy] = useState('date');
  const [duePage, setDuePage] = useState(1);
  const [paymentPage, setPaymentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    Promise.all([axios.get('/members'), axios.get('/payments'), axios.get('/expenses')])
      .then(([membersResponse, paymentsResponse, expensesResponse]) => {
        setMembers(membersResponse.data.data || []);
        setPayments(paymentsResponse.data.data || []);
        setExpenses(expensesResponse.data.data || []);
      })
      .catch((loadError) => setError(loadError.response?.data?.message || 'Unable to load report data.'))
      .finally(() => setLoading(false));
  }, []);

  const selectPeriod = (value) => {
    setPeriod(value);
    if (value === 'custom') return;
    const now = new Date();
    const today = isoDate(now);
    if (value === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (value === 'yesterday') {
      now.setDate(now.getDate() - 1);
      setStartDate(isoDate(now));
      setEndDate(isoDate(now));
    } else if (value === 'this_week') {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay());
      setStartDate(isoDate(start));
      setEndDate(today);
    } else if (value === 'this_month') {
      setStartDate(isoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
      setEndDate(today);
    } else if (value === 'previous_month') {
      setStartDate(isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      setEndDate(isoDate(new Date(now.getFullYear(), now.getMonth(), 0)));
    }
  };

  const report = useMemo(() => {
    const membersInPeriod = members.filter((member) => dateOnly(member.joining_date) <= endDate);
    const activeMembers = membersInPeriod.filter((member) => dateOnly(member.start_date || member.joining_date) <= endDate && dateOnly(member.end_date) >= endDate);
    const expiredMembers = membersInPeriod.filter((member) => dateOnly(member.end_date) < endDate);
    const upcomingRenewals = membersInPeriod.filter((member) => dateOnly(member.end_date) >= startDate && dateOnly(member.end_date) <= endDate);
    const dueMembers = membersInPeriod.filter((member) => Number(member.remaining_amount) > 0 && dateOnly(member.payment_due_date || member.end_date) >= startDate && dateOnly(member.payment_due_date || member.end_date) <= endDate);
    const paymentRows = payments.filter((payment) => payment.transaction_date &&
      dateOnly(payment.transaction_date) >= startDate && dateOnly(payment.transaction_date) <= endDate);
    const expenseRows = expenses.filter((expense) => dateOnly(expense.date) >= startDate && dateOnly(expense.date) <= endDate);
    const totalCollected = paymentRows.reduce((total, payment) => total + Number(payment.amount || 0), 0);
    const cashCollected = paymentRows.filter((payment) => payment.type === 'cash').reduce((total, payment) => total + Number(payment.amount || 0), 0);
    const onlineCollected = paymentRows.filter((payment) => payment.type === 'online').reduce((total, payment) => total + Number(payment.amount || 0), 0);
    const renewalCollected = paymentRows.filter((payment) => payment.source === 'renewal').reduce((total, payment) => total + Number(payment.amount || 0), 0);
    const totalExpenses = expenseRows.reduce((total, expense) => total + Number(expense.amount || 0), 0);
    const outstanding = dueMembers.reduce((total, member) => total + Number(member.remaining_amount || 0), 0);
    const undatedLegacy = payments.filter((payment) => payment.source === 'legacy_balance' && !payment.transaction_date)
      .reduce((total, payment) => total + Number(payment.amount || 0), 0);
    return {
      totalMembers: membersInPeriod.length,
      activeMembers: activeMembers.length,
      expiredMembers: expiredMembers.length,
      upcomingRenewals: upcomingRenewals.length,
      pendingPayments: dueMembers.length,
      totalCollected,
      cashCollected,
      onlineCollected,
      renewalCollected,
      outstanding,
      totalExpenses,
      net: totalCollected - totalExpenses,
      undatedLegacy,
      paymentRows,
      expenseRows,
      dueMembers,
    };
  }, [members, payments, expenses, startDate, endDate]);
  useEffect(() => { setDuePage(1); setPaymentPage(1); }, [startDate, endDate, sortBy]);

  const dueRows = report.dueMembers.slice().sort((left, right) => (
    sortBy === 'amount'
      ? Number(right.remaining_amount) - Number(left.remaining_amount)
      : String(left.payment_due_date || left.end_date).localeCompare(String(right.payment_due_date || right.end_date))
  ));
  const paymentRows = report.paymentRows.slice().sort((left, right) => (
    sortBy === 'amount'
      ? Math.abs(Number(right.amount)) - Math.abs(Number(left.amount))
      : String(right.transaction_date || '').localeCompare(String(left.transaction_date || ''))
  ));
  const visibleDueRows = dueRows.slice((duePage - 1) * pageSize, duePage * pageSize);
  const visiblePaymentRows = paymentRows.slice((paymentPage - 1) * pageSize, paymentPage * pageSize);

  const downloadCsv = () => {
    const rows = [
      ['Metric', 'Value'],
      ['Period', `${startDate} to ${endDate}`],
      ['Total members', report.totalMembers],
      ['Active members', report.activeMembers],
      ['Expired members', report.expiredMembers],
      ['Upcoming renewals', report.upcomingRenewals],
      ['Pending payments', report.pendingPayments],
      ['Total collected', report.totalCollected.toFixed(2)],
      ['Cash collected', report.cashCollected.toFixed(2)],
      ['Online collected', report.onlineCollected.toFixed(2)],
      ['Renewal collections', report.renewalCollected.toFixed(2)],
      ['Outstanding amount', report.outstanding.toFixed(2)],
      ['Total expenses', report.totalExpenses.toFixed(2)],
      ['Undated legacy balances excluded from date totals', report.undatedLegacy.toFixed(2)],
      ['Net', report.net.toFixed(2)],
      [],
      ['Payments', 'Member', 'Method', 'Amount', 'Balance after'],
      ...report.paymentRows.map((payment) => [dateOnly(payment.transaction_date), payment.member_name, payment.type, payment.amount, payment.remaining_amount ?? '']),
      [],
      ['Expenses', 'Category', 'Description', 'Amount'],
      ...report.expenseRows.map((expense) => [expense.date, expense.category, expense.description, expense.amount]),
    ];
    const csv = rows.map((row) => row.map((field) => `"${String(field ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
    link.download = `gym_report_${startDate}_to_${endDate}.csv`;
    link.click();
  };

  if (loading) return <Loader />;
  const cards = [
    ['Total Members', report.totalMembers, '/members'],
    ['Active Members', report.activeMembers, '/members'],
    ['Expired Members', report.expiredMembers, '/renewals'],
    ['Upcoming Renewals', report.upcomingRenewals, '/renewals'],
    ['Pending Payments', report.pendingPayments, '/payments/pending'],
    ['Total Collected', `₹${report.totalCollected.toFixed(2)}`, '/payments'],
    ['Cash Collections', `₹${report.cashCollected.toFixed(2)}`, '/payments'],
    ['Online Collections', `₹${report.onlineCollected.toFixed(2)}`, '/payments'],
    ['Renewal Collections', `₹${report.renewalCollected.toFixed(2)}`, '/renewals'],
    ['Outstanding Amount', `₹${report.outstanding.toFixed(2)}`, '/payments/pending'],
  ];

  return (
    <Layout>
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div><h2 className="text-3xl font-semibold">Reports</h2><p className="mt-2 text-slate-500">Membership, renewal, payment, and expense totals for the selected period.</p></div>
        <button type="button" onClick={downloadCsv} className="rounded-2xl bg-emerald-600 px-4 py-3 font-semibold text-white"><FaFileExcel className="mr-2 inline" />Export CSV</button>
      </div>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      <section className="mb-6 grid gap-4 rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950 md:grid-cols-4">
        <label className="text-sm">Period<select value={period} onChange={(event) => selectPeriod(event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900"><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="this_week">This week</option><option value="this_month">This month</option><option value="previous_month">Previous month</option><option value="custom">Custom date range</option></select></label>
        <label className="text-sm">From<input type="date" value={startDate} onChange={(event) => { setPeriod('custom'); setStartDate(event.target.value); }} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900" /></label>
        <label className="text-sm">To<input type="date" value={endDate} onChange={(event) => { setPeriod('custom'); setEndDate(event.target.value); }} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900" /></label>
        <p className="self-end text-sm text-slate-500">{startDate} to {endDate}</p>
      </section>
      {report.undatedLegacy > 0 && <p className="mb-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">₹{report.undatedLegacy.toFixed(2)} in legacy payment balances have no recorded transaction date and are excluded from date-based collection totals.</p>}
      <label className="mb-5 inline-block text-sm">Sort tables by<select value={sortBy} onChange={(event) => setSortBy(event.target.value)} className="ml-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="date">Date</option><option value="amount">Amount</option></select></label>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value, target]) => <Link key={label} to={target} className="rounded-3xl border border-slate-200 bg-white p-5 transition hover:shadow-lg dark:border-slate-800 dark:bg-slate-950"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-3xl font-semibold">{value}</p></Link>)}
      </div>
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <div className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950"><p className="text-sm text-slate-500">Expenses in period</p><p className="mt-2 text-3xl font-semibold text-red-600">₹{report.totalExpenses.toFixed(2)}</p></div>
        <div className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950"><p className="text-sm text-slate-500">Net collected less expenses</p><p className={`mt-2 text-3xl font-semibold ${report.net < 0 ? 'text-red-600' : 'text-emerald-600'}`}>₹{report.net.toFixed(2)}</p></div>
      </div>

      <div className="mb-6 overflow-x-auto rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <h3 className="px-5 pt-5 text-lg font-semibold">Outstanding members due in selected period</h3>
        <table className="min-w-full text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-900"><tr><th className="px-4 py-4">Member</th><th className="px-4 py-4">Package</th><th className="px-4 py-4">Due date</th><th className="px-4 py-4">Amount outstanding</th></tr></thead><tbody className="divide-y divide-slate-200 dark:divide-slate-800">
          {visibleDueRows.map((member) => <tr key={member.id}><td className="px-4 py-4">{member.full_name} · {member.mobile_number}</td><td className="px-4 py-4">{member.package_name}</td><td className="px-4 py-4">{formatDate(member.payment_due_date || member.end_date)}</td><td className="px-4 py-4 font-semibold text-red-600">₹{Number(member.remaining_amount).toFixed(2)}</td></tr>)}
          {!report.dueMembers.length && <tr><td colSpan="4" className="px-4 py-8 text-center text-slate-500">No outstanding balances due in this period.</td></tr>}
        </tbody></table>
        <Pagination page={duePage} pageSize={pageSize} total={dueRows.length} onPageChange={setDuePage} onPageSizeChange={(size) => { setPageSize(size); setDuePage(1); setPaymentPage(1); }} />
      </div>

      <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <h3 className="px-5 pt-5 text-lg font-semibold">Payments in selected period</h3>
        <table className="min-w-full text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-900"><tr><th className="px-4 py-4">Date</th><th className="px-4 py-4">Member</th><th className="px-4 py-4">Method</th><th className="px-4 py-4">Amount</th><th className="px-4 py-4">Balance after</th></tr></thead><tbody className="divide-y divide-slate-200 dark:divide-slate-800">
          {visiblePaymentRows.map((payment) => <tr key={payment.id}><td className="px-4 py-4">{formatDate(payment.transaction_date)}</td><td className="px-4 py-4">{payment.member_name}</td><td className="px-4 py-4 capitalize">{payment.type} {payment.source === 'renewal' ? '· Renewal' : ''}</td><td className="px-4 py-4">₹{Number(payment.amount).toFixed(2)}</td><td className="px-4 py-4">{payment.remaining_amount === null ? '—' : `₹${Number(payment.remaining_amount).toFixed(2)}`}</td></tr>)}
          {!report.paymentRows.length && <tr><td colSpan="5" className="px-4 py-8 text-center text-slate-500">No payments in this period.</td></tr>}
        </tbody></table>
        <Pagination page={paymentPage} pageSize={pageSize} total={paymentRows.length} onPageChange={setPaymentPage} onPageSizeChange={(size) => { setPageSize(size); setDuePage(1); setPaymentPage(1); }} />
      </div>
    </Layout>
  );
};

export default Reports;
