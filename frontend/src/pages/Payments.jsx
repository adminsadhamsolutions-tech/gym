import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FaPlus, FaPrint, FaReceipt, FaWhatsapp } from 'react-icons/fa';
import axios from '../api/axiosConfig';
import Layout from '../components/layout/Layout';
import Loader from '../components/ui/Loader';
import Alert from '../components/ui/Alert';
import Pagination from '../components/ui/Pagination';
import { prepareWhatsAppMessage } from '../utils/whatsapp';
import { createRequestKey } from '../utils/requestKey';

const isoDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));
const formatCurrency = (value) => `₹${Number(value || 0).toFixed(2)}`;

const Payments = () => {
  const [searchParams] = useSearchParams();
  const [members, setMembers] = useState([]);
  const [payments, setPayments] = useState([]);
  const [memberId, setMemberId] = useState(searchParams.get('member_id') || '');
  const [cashAmount, setCashAmount] = useState('');
  const [onlineAmount, setOnlineAmount] = useState('');
  const [purpose, setPurpose] = useState('membership');
  const [paymentDate, setPaymentDate] = useState(isoDate(new Date()));
  const [dueDate, setDueDate] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [historyMemberId, setHistoryMemberId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [openingId, setOpeningId] = useState(null);
  const [openedReceipts, setOpenedReceipts] = useState([]);
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const paymentKeyRef = useRef(null);
  const [sortBy, setSortBy] = useState('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const loadData = async () => {
    const [membersResponse, paymentsResponse] = await Promise.all([axios.get('/members'), axios.get('/payments')]);
    setMembers(membersResponse.data.data || []);
    setPayments(paymentsResponse.data.data || []);
  };

  useEffect(() => {
    loadData()
      .catch((loadError) => setError(loadError.response?.data?.message || 'Unable to load payment information.'))
      .finally(() => setLoading(false));
  }, []);

  const selectedMember = members.find((member) => String(member.id) === String(memberId));
  const remainingForSelected = selectedMember ? Number(selectedMember.remaining_amount || 0) : 0;
  const amountReceived = Number(cashAmount || 0) + Number(onlineAmount || 0);
  useEffect(() => {
    setDueDate(selectedMember?.payment_due_date || '');
  }, [memberId, members]);
  const filteredPayments = useMemo(() => payments.filter((payment) => {
    const date = String(payment.transaction_date || '').slice(0, 10);
    if ((from || to) && !date) return false;
    return (!from || date >= from) && (!to || date <= to) &&
      (!historyMemberId || String(payment.member_id) === String(historyMemberId));
  }).sort((left, right) => {
    if (sortBy === 'amount') return Math.abs(Number(right.amount)) - Math.abs(Number(left.amount));
    if (sortBy === 'name') return String(left.member_name).localeCompare(String(right.member_name));
    return String(right.transaction_date || '').localeCompare(String(left.transaction_date || '')) || Number(right.id) - Number(left.id);
  }), [payments, from, to, historyMemberId, sortBy]);

  const groupedPayments = useMemo(() => {
    const groups = new Map();
    filteredPayments.forEach((payment) => {
      const key = payment.payment_group_key || `payment-${payment.id}`;
      const group = groups.get(key) || { ...payment, payment_group_key: key, rows: [] };
      group.rows.push(payment);
      groups.set(key, group);
    });
    return Array.from(groups.values()).map((group) => {
      const lastPayment = group.rows.reduce((latest, item) => Number(item.id) > Number(latest.id) ? item : latest, group.rows[0]);
      const cash = group.rows.filter((item) => item.type === 'cash').reduce((total, item) => total + Number(item.amount || 0), 0);
      const online = group.rows.filter((item) => item.type === 'online').reduce((total, item) => total + Number(item.amount || 0), 0);
      const balanceAfter = lastPayment.remaining_amount === null ? null : Number(lastPayment.remaining_amount);
      const totalAmount = Number(group.total_amount ?? group.membership_amount ?? 0);
      const paidAfter = balanceAfter === null ? null : Math.max(totalAmount - balanceAfter, 0);
      return {
        ...group,
        amount: cash + online,
        cash_amount: cash,
        online_amount: online,
        balance_after: balanceAfter,
        total_amount: totalAmount,
        paid_after: paidAfter,
        payment_status: balanceAfter === null
          ? (group.source === 'legacy_balance' ? 'unknown' : group.payment_status)
          : balanceAfter <= 0 ? 'paid' : paidAfter > 0 ? 'partially_paid' : 'unpaid',
        payment_modes: [
          cash > 0 ? `Cash ${formatCurrency(cash)}` : '',
          online > 0 ? `Online ${formatCurrency(online)}` : '',
        ].filter(Boolean).join(' + '),
      };
    });
  }, [filteredPayments]);

  useEffect(() => setPage(1), [from, to, historyMemberId, sortBy]);
  const visiblePayments = groupedPayments.slice((page - 1) * pageSize, page * pageSize);

  const summary = useMemo(() => filteredPayments.reduce((result, payment) => {
    if (!payment.transaction_date) return result;
    const value = Number(payment.amount || 0);
    result.total += value;
    if (payment.type === 'cash') result.cash += value;
    else result.online += value;
    return result;
  }, { total: 0, cash: 0, online: 0 }), [filteredPayments]);
  const undatedLegacyTotal = useMemo(() => payments
    .filter((payment) => payment.source === 'legacy_balance' && !payment.transaction_date)
    .reduce((total, payment) => total + Number(payment.amount || 0), 0), [payments]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!selectedMember || amountReceived <= 0) return;
    if (amountReceived > remainingForSelected) {
      setError('Payment cannot be more than the outstanding amount.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      if (!paymentKeyRef.current) paymentKeyRef.current = createRequestKey();
      const response = await axios.post('/payments', {
        member_id: memberId,
        cash_amount: cashAmount || 0,
        online_amount: onlineAmount || 0,
        payment_purpose: purpose,
        transaction_date: paymentDate,
        due_date: dueDate || undefined,
      }, { headers: { 'Idempotency-Key': paymentKeyRef.current } });
      try {
        await loadData();
      } catch (refreshError) {
        setError(refreshError.response?.data?.message || 'Payment was saved, but the latest data could not be refreshed. Retry safely to refresh.');
        return;
      }
      setCashAmount('');
      setOnlineAmount('');
      setPaymentDate(isoDate(new Date()));
      paymentKeyRef.current = null;
      setSuccess(response.data.message || 'Payment recorded successfully.');
    } catch (saveError) {
      setError(saveError.response?.data?.message || 'Could not save payment. Retrying will reuse the same request key.');
    } finally {
      setSaving(false);
    }
  };

  const openReceipt = (payment) => {
    setReceipt(payment);
  };

  const printReceipt = () => {
    if (!receipt) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      setError('The receipt window was blocked. Allow pop-ups and retry.');
      return;
    }
    const methods = [
      receipt.cash_amount > 0 ? `Cash ${formatCurrency(receipt.cash_amount)}` : '',
      receipt.online_amount > 0 ? `Online ${formatCurrency(receipt.online_amount)}` : '',
    ].filter(Boolean).join(' + ');
    const paymentDateLabel = receipt.transaction_date
      ? new Date(`${receipt.transaction_date}T00:00:00`).toLocaleDateString('en-IN')
      : 'Date unknown';
    const rows = [
      ['Payment date', paymentDateLabel],
      ['Payment purpose', String(receipt.payment_purpose || 'membership').replace('_', ' ')],
      ['Payment mode', methods || receipt.rows.map((item) => item.type).join(', ')],
      ['Amount received', formatCurrency(receipt.amount)],
      ['Total amount', formatCurrency(receipt.total_amount)],
      ['Paid after this payment', receipt.paid_after === null ? 'Not available for legacy history' : formatCurrency(receipt.paid_after)],
      ['Remaining due', receipt.balance_after === null ? 'Not available for legacy history' : formatCurrency(receipt.balance_after)],
      ['Next due date', receipt.due_date ? new Date(`${receipt.due_date}T00:00:00`).toLocaleDateString('en-IN') : 'Not set'],
    ];
    const details = rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join('');
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html><head><title>Payment receipt</title><style>body{font:16px Arial,sans-serif;color:#172033;margin:40px}h1{font-size:24px}p{color:#475569}table{border-collapse:collapse;width:100%;margin-top:24px}th,td{text-align:left;padding:12px;border:1px solid #cbd5e1}th{width:42%;background:#f8fafc}@media print{body{margin:12mm}}</style></head><body><h1>Gym ERP Payment Receipt</h1><p>${escapeHtml(receipt.member_name)} · ${escapeHtml(receipt.member_mobile)}<br>${escapeHtml(receipt.package_name || 'Membership')}</p><table>${details}</table><p>Thank you.</p></body></html>`);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const openWhatsAppReceipt = async (payment) => {
    setOpeningId(payment.id);
    setError('');
    const popup = window.open('', '_blank');
    try {
      await prepareWhatsAppMessage(payment.member_id, 'payment_received', { payment_id: payment.id }, popup);
      setOpenedReceipts((previous) => [...previous, payment.payment_group_key]);
      setSuccess(`WhatsApp opened for ${payment.member_name}. Review the receipt and press Send.`);
    } catch (messageError) {
      setError(messageError.response?.data?.message || messageError.message || 'Unable to prepare the receipt.');
    } finally {
      setOpeningId(null);
    }
  };

  if (loading) return <Loader />;

  return (
    <Layout>
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div><h2 className="text-3xl font-semibold">Payments</h2><p className="mt-2 text-slate-500">Record payments and review their complete, date-filterable history.</p></div>
        <Link to="/payments/pending" className="rounded-2xl border border-red-300 px-4 py-2 font-medium text-red-700 dark:text-red-300">View pending payments</Link>
      </div>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      {success && <Alert type="success" message={success} onClose={() => setSuccess('')} />}

      <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <h3 className="mb-4 text-xl font-semibold">Record payment</h3>
        <form onSubmit={handleSubmit} className="grid gap-4 md:grid-cols-4">
          <select value={memberId} onChange={(event) => {
            setMemberId(event.target.value);
            setDueDate(members.find((item) => String(item.id) === event.target.value)?.payment_due_date || '');
            setError('');
          }} required className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
            <option value="">Select member</option>
            {members.filter((member) => Number(member.remaining_amount) > 0).map((member) => <option key={member.id} value={member.id}>{member.full_name} · Due ₹{Number(member.remaining_amount).toFixed(2)}</option>)}
          </select>
          <select value={purpose} onChange={(event) => setPurpose(event.target.value)} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900"><option value="joining_fee">Joining Fee</option><option value="membership">Membership</option><option value="renewal">Renewal</option><option value="other">Other</option></select>
          <input type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} required aria-label="Payment received date" className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900" />
          <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} aria-label="Next payment due date" className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900" />
          <input type="number" min="0" max={remainingForSelected || undefined} step="0.01" value={cashAmount} onChange={(event) => setCashAmount(event.target.value)} placeholder="Cash received" aria-label="Cash amount received" className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900" />
          <input type="number" min="0" max={remainingForSelected || undefined} step="0.01" value={onlineAmount} onChange={(event) => setOnlineAmount(event.target.value)} placeholder="Online received" aria-label="Online amount received" className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900" />
          <button type="submit" disabled={saving || !selectedMember || amountReceived <= 0} className="rounded-2xl bg-sky-600 px-4 py-3 font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : <><FaPlus className="mr-2 inline" />Save payment</>}</button>
        </form>
        {selectedMember && <p className="mt-3 text-sm text-slate-500">Total received: {formatCurrency(amountReceived)} · Balance remaining after payment: {formatCurrency(Math.max(remainingForSelected - amountReceived, 0))}</p>}
      </section>

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[['Collected in range', summary.total], ['Cash', summary.cash], ['Online', summary.online]].map(([label, value]) => <div key={label} className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-3xl font-semibold">₹{value.toFixed(2)}</p></div>)}
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5 dark:border-amber-900 dark:bg-amber-950"><p className="text-sm text-amber-800 dark:text-amber-200">Undated legacy balances</p><p className="mt-2 text-3xl font-semibold text-amber-900 dark:text-amber-100">₹{undatedLegacyTotal.toFixed(2)}</p></div>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">Member history<select value={historyMemberId} onChange={(event) => setHistoryMemberId(event.target.value)} className="mt-1 block rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="">All members</option>{members.map((member) => <option key={member.id} value={member.id}>{member.full_name}</option>)}</select></label>
        <label className="text-sm">From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1 block rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
        <label className="text-sm">To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="mt-1 block rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
        <label className="text-sm">Sort by<select value={sortBy} onChange={(event) => setSortBy(event.target.value)} className="mt-1 block rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="newest">Newest first</option><option value="amount">Amount</option><option value="name">Member name</option></select></label>
        <span className="pb-2 text-sm text-slate-500">{groupedPayments.length} receipts · {filteredPayments.length} payment entries</span>
      </div>

      <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-900"><tr><th className="px-4 py-4">Payment date</th><th className="px-4 py-4">Member / Phone</th><th className="px-4 py-4">Package</th><th className="px-4 py-4">Purpose / Source</th><th className="px-4 py-4">Payment mode</th><th className="px-4 py-4">Received</th><th className="px-4 py-4">Total amount</th><th className="px-4 py-4">Cash</th><th className="px-4 py-4">Online</th><th className="px-4 py-4">Paid after</th><th className="px-4 py-4">Due after</th><th className="px-4 py-4">Status</th><th className="px-4 py-4">Receipt</th></tr></thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {visiblePayments.map((payment) => <tr key={payment.id}>
              <td className="px-4 py-4">{payment.transaction_date ? new Date(`${payment.transaction_date}T00:00:00`).toLocaleDateString('en-IN') : 'Date unknown'}</td>
              <td className="px-4 py-4"><strong>{payment.member_name}</strong><div className="text-xs text-slate-500">{payment.member_mobile}</div></td>
              <td className="px-4 py-4">{payment.package_name || '—'}</td>
              <td className="px-4 py-4 capitalize">{String(payment.payment_purpose || 'membership').replace('_', ' ')}<div className="text-xs text-slate-500">{payment.source === 'legacy_balance' ? 'Legacy balance' : payment.source === 'renewal' ? 'Renewal' : payment.source === 'member_adjustment' ? 'Member edit adjustment' : 'Recorded'}</div></td>
              <td className="px-4 py-4">{payment.payment_modes || '—'}</td>
              <td className={`px-4 py-4 font-semibold ${Number(payment.amount) < 0 ? 'text-amber-600' : ''}`}>{formatCurrency(payment.amount)}</td>
              <td className="px-4 py-4">{formatCurrency(payment.total_amount)}</td>
              <td className="px-4 py-4">{formatCurrency(payment.cash_amount)}</td>
              <td className="px-4 py-4">{formatCurrency(payment.online_amount)}</td>
              <td className="px-4 py-4">{payment.paid_after === null ? '—' : formatCurrency(payment.paid_after)}</td>
              <td className="px-4 py-4">{payment.balance_after === null ? '—' : formatCurrency(payment.balance_after)}{payment.due_date && <div className="text-xs text-slate-500">Due {new Date(`${payment.due_date}T00:00:00`).toLocaleDateString('en-IN')}</div>}</td>
              <td className="px-4 py-4 capitalize">{String(payment.payment_status || '').replace('_', ' ')}</td>
              <td className="px-4 py-4"><div className="flex flex-col gap-2">{Number(payment.amount) > 0 && !['legacy_balance', 'member_adjustment'].includes(payment.source) && <>
                <button type="button" onClick={() => openReceipt(payment)} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2"><FaReceipt />View</button>
                <button type="button" onClick={() => openWhatsAppReceipt(payment)} disabled={openingId === payment.id || openedReceipts.includes(payment.payment_group_key)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-white disabled:opacity-50"><FaWhatsapp />{openingId === payment.id ? 'Preparing…' : openedReceipts.includes(payment.payment_group_key) ? 'Opened' : 'WhatsApp'}</button>
              </>}</div></td>
            </tr>)}
            {!groupedPayments.length && <tr><td colSpan="13" className="px-4 py-10 text-center text-slate-500">No payments in this date range.</td></tr>}
          </tbody>
        </table>
        <Pagination page={page} pageSize={pageSize} total={groupedPayments.length} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </div>
      {receipt && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-label="Payment receipt">
        <section className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-950">
          <div className="flex items-start justify-between gap-4"><div><h3 className="text-2xl font-semibold">Payment receipt</h3><p className="mt-1 text-sm text-slate-500">{receipt.member_name} · {receipt.member_mobile}</p><p className="text-sm text-slate-500">{receipt.package_name || 'Membership'}</p></div><button type="button" onClick={() => setReceipt(null)} className="rounded-xl border px-3 py-2">Close</button></div>
          <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
            <dt className="text-slate-500">Payment date</dt><dd>{receipt.transaction_date ? new Date(`${receipt.transaction_date}T00:00:00`).toLocaleDateString('en-IN') : 'Date unknown'}</dd>
            <dt className="text-slate-500">Purpose</dt><dd className="capitalize">{String(receipt.payment_purpose || 'membership').replace('_', ' ')}</dd>
            <dt className="text-slate-500">Payment mode</dt><dd>{receipt.payment_modes || '—'}</dd>
            <dt className="text-slate-500">Amount received</dt><dd className="font-semibold">{formatCurrency(receipt.amount)}</dd>
            <dt className="text-slate-500">Total amount</dt><dd>{formatCurrency(receipt.total_amount)}</dd>
            <dt className="text-slate-500">Paid after payment</dt><dd>{receipt.paid_after === null ? 'Unavailable for legacy history' : formatCurrency(receipt.paid_after)}</dd>
            <dt className="text-slate-500">Remaining due</dt><dd>{receipt.balance_after === null ? 'Unavailable for legacy history' : formatCurrency(receipt.balance_after)}</dd>
            <dt className="text-slate-500">Next due date</dt><dd>{receipt.due_date ? new Date(`${receipt.due_date}T00:00:00`).toLocaleDateString('en-IN') : 'Not set'}</dd>
          </dl>
          {receipt.source === 'legacy_balance' && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">This is an undated legacy balance summary, not an individual transaction receipt.</p>}
          <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={printReceipt} className="rounded-xl bg-sky-600 px-4 py-2 font-semibold text-white"><FaPrint className="mr-2 inline" />Print receipt</button><button type="button" onClick={() => setReceipt(null)} className="rounded-xl border px-4 py-2">Done</button></div>
        </section>
      </div>}
    </Layout>
  );
};

export default Payments;
