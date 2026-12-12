import { useEffect, useMemo, useState } from 'react';
import { FaSearch, FaWhatsapp } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import axios from '../api/axiosConfig';
import Layout from '../components/layout/Layout';
import Alert from '../components/ui/Alert';
import Loader from '../components/ui/Loader';
import { prepareWhatsAppMessage } from '../utils/whatsapp';
import Pagination from '../components/ui/Pagination';

const dateOnly = (value) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-IN') : 'Not set';
const isoDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const PendingPayments = () => {
  const [members, setMembers] = useState([]);
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [openingId, setOpeningId] = useState(null);
  const [opened, setOpened] = useState([]);
  const [dueDateDrafts, setDueDateDrafts] = useState({});
  const [savingDueDateId, setSavingDueDateId] = useState(null);
  const [sortBy, setSortBy] = useState('due_date');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    axios.get('/payments/pending')
      .then((response) => setMembers(response.data.data || []))
      .catch((loadError) => setError(loadError.response?.data?.message || 'Unable to load pending payments.'))
      .finally(() => setLoading(false));
  }, []);

  const range = useMemo(() => {
    const now = new Date();
    if (period === 'today') return { from: isoDate(now), to: isoDate(now) };
    if (period === 'tomorrow') {
      now.setDate(now.getDate() + 1);
      return { from: isoDate(now), to: isoDate(now) };
    }
    if (period === 'week') {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay());
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      return { from: isoDate(start), to: isoDate(end) };
    }
    if (period === 'month') {
      return {
        from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)),
        to: isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
      };
    }
    if (period === 'custom') return { from, to };
    return { from: '', to: '' };
  }, [period, from, to]);

  const filtered = useMemo(() => members.filter((member) => {
    const query = search.toLowerCase();
    const matchesText = [member.full_name, member.mobile_number, member.package_name]
      .some((value) => String(value || '').toLowerCase().includes(query));
    const due = member.payment_due_date || '';
    const matchesDates = (!range.from || due >= range.from) && (!range.to || due <= range.to);
    return matchesText && matchesDates;
  }).sort((left, right) => {
    if (sortBy === 'balance') return Number(right.remaining_amount) - Number(left.remaining_amount);
    if (sortBy === 'name') return String(left.full_name).localeCompare(String(right.full_name));
    return String(left.payment_due_date || '').localeCompare(String(right.payment_due_date || ''));
  }), [members, search, range, sortBy]);

  useEffect(() => setPage(1), [search, period, from, to, sortBy]);
  const visibleMembers = filtered.slice((page - 1) * pageSize, page * pageSize);

  const totals = useMemo(() => filtered.reduce((result, member) => ({
    total: result.total + Number(member.membership_amount || 0),
    paid: result.paid + Number(member.paid_amount || 0),
    due: result.due + Number(member.remaining_amount || 0),
  }), { total: 0, paid: 0, due: 0 }), [filtered]);

  const openReminder = async (member) => {
    setOpeningId(member.member_id);
    setError('');
    const popup = window.open('', '_blank');
    try {
      await prepareWhatsAppMessage(member.member_id, 'pending_payment', {}, popup);
      setOpened((previous) => [...previous, member.member_id]);
      setSuccess(`WhatsApp opened for ${member.full_name}. Review the reminder and press Send.`);
    } catch (openError) {
      setError(openError.response?.data?.message || openError.message || 'Unable to prepare WhatsApp reminder.');
    } finally {
      setOpeningId(null);
    }
  };

  const saveDueDate = async (member) => {
    const dueDate = dueDateDrafts[member.member_id] ?? member.payment_due_date ?? '';
    if (!dueDate) {
      setError('Select a due date before saving.');
      return;
    }
    setSavingDueDateId(member.member_id);
    setError('');
    setSuccess('');
    try {
      await axios.put('/payments/due-date', { member_id: member.member_id, due_date: dueDate });
      setMembers((previous) => previous.map((item) => item.member_id === member.member_id
        ? { ...item, payment_due_date: dueDate }
        : item));
      setDueDateDrafts((previous) => {
        const next = { ...previous };
        delete next[member.member_id];
        return next;
      });
      setSuccess(`Next payment due date updated for ${member.full_name}.`);
    } catch (saveError) {
      setError(saveError.response?.data?.message || 'Unable to update the payment due date.');
    } finally {
      setSavingDueDateId(null);
    }
  };

  if (loading) return <Loader />;

  return (
    <Layout>
      <div className="mb-6">
        <h2 className="text-3xl font-semibold text-slate-900 dark:text-slate-100">Pending Payments</h2>
        <p className="mt-2 text-slate-500 dark:text-slate-400">Outstanding member balances, due dates, and payment status.</p>
      </div>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      {success && <Alert type="success" message={success} onClose={() => setSuccess('')} />}

      <div className="mb-6 grid gap-4 md:grid-cols-3">
        {[['Membership total', totals.total], ['Paid', totals.paid], ['Outstanding', totals.due]].map(([label, amount]) => (
          <div key={label} className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
            <p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-3xl font-semibold">₹{amount.toFixed(2)}</p>
          </div>
        ))}
      </div>

      <div className="mb-5 grid gap-3 lg:grid-cols-[1fr_220px_1fr_1fr]">
        <div className="relative">
          <FaSearch className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search member, phone, package" className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-11 pr-4 dark:border-slate-700 dark:bg-slate-950" />
        </div>
        <select value={period} onChange={(event) => setPeriod(event.target.value)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-950">
          <option value="all">All due dates</option><option value="today">Today</option><option value="tomorrow">Tomorrow</option><option value="week">This week</option><option value="month">This month</option><option value="custom">Custom date range</option>
        </select>
        {period === 'custom' && <>
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-950" aria-label="Due date from" />
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-950" aria-label="Due date to" />
        </>}
        <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-950" aria-label="Sort pending balances">
          <option value="due_date">Due date</option><option value="balance">Highest balance</option><option value="name">Name A–Z</option>
        </select>
        {period !== 'custom' && <p className="self-center text-sm text-slate-500">Showing {filtered.length} members</p>}
      </div>

      <div className="mb-3 text-sm text-slate-600 dark:text-slate-300">Members with outstanding balances: <strong>{filtered.length}</strong></div>
      <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-300"><tr>
            <th className="px-4 py-4">Member / Phone</th><th className="px-4 py-4">Package</th><th className="px-4 py-4">Total</th><th className="px-4 py-4">Paid</th><th className="px-4 py-4">Due</th><th className="px-4 py-4">Due date</th><th className="px-4 py-4">Status</th><th className="px-4 py-4">Action</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {visibleMembers.map((member) => <tr key={member.member_id}>
              <td className="px-4 py-4"><strong>{member.full_name}</strong><div className="text-xs text-slate-500">{member.mobile_number}</div></td>
              <td className="px-4 py-4">{member.package_name || '—'}</td>
              <td className="px-4 py-4">₹{Number(member.membership_amount).toFixed(2)}</td>
              <td className="px-4 py-4">₹{Number(member.paid_amount).toFixed(2)}</td>
              <td className="px-4 py-4 font-semibold text-red-600">₹{Number(member.remaining_amount).toFixed(2)}</td>
              <td className={`px-4 py-4 font-medium ${member.payment_due_date && member.payment_due_date < isoDate(new Date()) ? 'text-red-600' : member.payment_due_date === isoDate(new Date()) ? 'text-amber-600' : 'text-emerald-600'}`}>
                <input type="date" value={dueDateDrafts[member.member_id] ?? member.payment_due_date ?? ''} onChange={(event) => setDueDateDrafts((previous) => ({ ...previous, [member.member_id]: event.target.value }))} className="rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900" aria-label={`Next payment due date for ${member.full_name}`} />
                {member.payment_due_date && member.payment_due_date < isoDate(new Date()) && <div className="mt-1 text-xs">Overdue</div>}
              </td>
              <td className="px-4 py-4 capitalize">{member.payment_status.replace('_', ' ')}</td>
              <td className="px-4 py-4"><div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => saveDueDate(member)} disabled={savingDueDateId === member.member_id} className="rounded-xl border px-3 py-2 disabled:opacity-50">{savingDueDateId === member.member_id ? 'Saving…' : 'Save due date'}</button>
                <Link to={`/payments?member_id=${member.member_id}`} className="rounded-xl bg-sky-600 px-3 py-2 text-white">Collect</Link>
                <button type="button" onClick={() => openReminder(member)} disabled={openingId === member.member_id || opened.includes(member.member_id)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-white disabled:opacity-50">
                  <FaWhatsapp />{openingId === member.member_id ? 'Preparing…' : opened.includes(member.member_id) ? 'Opened' : 'Reminder'}
                </button>
              </div></td>
            </tr>)}
            {!filtered.length && <tr><td colSpan="8" className="px-4 py-10 text-center text-slate-500">No outstanding balances for this date range.</td></tr>}
          </tbody>
        </table>
        <Pagination page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </div>
    </Layout>
  );
};

export default PendingPayments;
