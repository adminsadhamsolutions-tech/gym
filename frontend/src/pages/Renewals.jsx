import { useEffect, useMemo, useRef, useState } from 'react';
import { FaSearch, FaSync, FaWhatsapp, FaEye, FaEdit } from 'react-icons/fa';
import axios, { BACKEND_ASSET_URL } from '../api/axiosConfig';
import Layout from '../components/layout/Layout';
import Loader from '../components/ui/Loader';
import Alert from '../components/ui/Alert';
import Modal from '../components/ui/Modal';
import ImagePreviewModal from '../components/ui/ImagePreviewModal';
import { prepareWhatsAppMessage } from '../utils/whatsapp';
import { createRequestKey } from '../utils/requestKey';
import Pagination from '../components/ui/Pagination';

const isoDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dateInputValue = (value) => {
  const date = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ? '' : date;
};
const nextDate = (date) => {
  const result = new Date(`${date}T00:00:00`);
  result.setDate(result.getDate() + 1);
  return isoDate(result);
};
const addDays = (date, count) => {
  if (!date || !Number.isFinite(Number(count)) || Number(count) < 1) return '';
  const result = new Date(`${date}T00:00:00`);
  result.setDate(result.getDate() + Number(count) - 1);
  return isoDate(result);
};
const daysBetween = (start, end) => Math.round((Date.parse(`${end}T00:00:00`) - Date.parse(`${start}T00:00:00`)) / 86400000) + 1;
const displayDate = (value) => {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN');
};
const buildAssetUrl = (assetPath) =>
  `${BACKEND_ASSET_URL.replace(/\/+$/, '')}/${String(assetPath).replace(/^\/+/, '')}`;
const prettyText = (value) => String(value || '').replace(/_/g, ' ');

/* Client-side search: name, mobile number (digits or formatted), package, membership ID.
   Runs on already-loaded rows, so typing never triggers a network request. */
const matchesSearch = (item, rawQuery) => {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query) return true;
  const queryDigits = query.replace(/\D/g, '');
  const fields = [
    item.full_name,
    item.mobile_number,
    item.package_name,
    item.membership_id,
    item.membership_no,
    item.member_code,
    item.member_id,
  ];
  return fields.some((value) => {
    if (value === null || value === undefined || value === '') return false;
    const text = String(value).toLowerCase();
    if (text.includes(query)) return true;
    return queryDigits.length > 0 && String(value).replace(/\D/g, '').includes(queryDigits);
  });
};

const renewalStatusClass = (status) =>
  status === 'overdue'
    ? 'bg-red-500/15 text-red-700 dark:text-red-300'
    : status === 'due_today'
    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';

const inputClass =
  'mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900';
const filterClass =
  'w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-950';

/* Avatar: square, face-friendly crop, falls back to initial if image fails */
const Avatar = ({ name, src, sizeClass = 'h-12 w-12', textClass = 'text-base', onClick }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initial = (name || '?').charAt(0).toUpperCase();

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} ${textClass} flex shrink-0 items-center justify-center rounded-2xl bg-slate-200 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300`}
      >
        {initial}
      </div>
    );
  }

  const image = (
    <img
      src={src}
      alt={name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`${sizeClass} aspect-square shrink-0 rounded-2xl bg-slate-200 object-cover object-top dark:bg-slate-800`}
    />
  );

  if (!onClick) return image;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative shrink-0 rounded-2xl focus:outline-none focus:ring-2 focus:ring-sky-400"
      aria-label={`View photo of ${name}`}
    >
      {image}
      <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/30 opacity-0 transition group-hover:opacity-100">
        <FaEye className="text-white" />
      </span>
    </button>
  );
};

const Renewals = () => {
  const [members, setMembers] = useState([]);
  const [history, setHistory] = useState([]);
  const [packages, setPackages] = useState([]);
  const [photoMap, setPhotoMap] = useState({});
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [member, setMember] = useState(null);
  const [editingRenewal, setEditingRenewal] = useState(null);
  const [loadingMemberId, setLoadingMemberId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [whatsappRetry, setWhatsappRetry] = useState(null);
  const [whatsappOpening, setWhatsappOpening] = useState(false);
  const [whatsappPreparing, setWhatsappPreparing] = useState('');
  const [markingRenewalSent, setMarkingRenewalSent] = useState(null);
  const [preparedMessages, setPreparedMessages] = useState({});
  const [imagePreviewOpen, setImagePreviewOpen] = useState(false);
  const [selectedImage, setSelectedImage] = useState('');
  const renewalKeyRef = useRef(null);
  const [sortBy, setSortBy] = useState('date');
  const [page, setPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [renewalForm, setRenewalForm] = useState({ package_id: '', package_name: '', start_date: '', duration_days: '', new_end_date: '', membership_amount: '', cash_amount: '', online_amount: '', transaction_date: isoDate(new Date()), payment_due_date: '', notes: '' });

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
    if (period === 'month') return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
    if (period === 'custom') return { from, to };
    return { from: '', to: '' };
  }, [period, from, to]);

  /* Fetches depend only on date range and status. Search is NOT sent to the server. */
  const loadData = async (signal) => {
    const filterParams = {
      from: range.from || undefined,
      to: range.to || undefined,
      status: statusFilter,
    };
    const [membersResponse, historyResponse, packagesResponse] = await Promise.all([
      axios.get('/renewals', { params: { ...filterParams, view: 'due' }, signal }),
      axios.get('/renewals', { params: filterParams, signal }),
      axios.get('/packages', { signal }),
    ]);
    setMembers(membersResponse.data.data || []);
    setHistory(historyResponse.data.data || []);
    setPackages(packagesResponse.data.data || []);

    /* Photo fallback: if /renewals does not return `photo`, take it from /members */
    try {
      const memberList = await axios.get('/members', { signal });
      const map = {};
      (memberList.data?.data || []).forEach((item) => {
        if (item.photo) map[item.id] = item.photo;
      });
      setPhotoMap(map);
    } catch {
      /* photos are optional, ignore */
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    /* Only the very first load shows the full-page loader. Later refreshes
       keep the page mounted so the filters keep their state. */
    if (hasLoadedRef.current) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    loadData(controller.signal)
      .catch((loadError) => {
        if (!controller.signal.aborted) {
          setError(loadError.response?.data?.message || 'Unable to load renewal information.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          hasLoadedRef.current = true;
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => controller.abort();
  // loadData reads the current range and status, so refetch only when those change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, statusFilter]);

  const photoFor = (row) => {
    const photo = row?.photo || photoMap[row?.member_id] || photoMap[row?.id];
    return photo ? buildAssetUrl(photo) : null;
  };

  const handleViewImage = (url) => {
    if (!url) return;
    setSelectedImage(url);
    setImagePreviewOpen(true);
  };

  const filteredMembers = useMemo(() => members
    .filter((item) => matchesSearch(item, search))
    .sort((left, right) => sortBy === 'amount'
      ? Number(right.amount) - Number(left.amount)
      : String(left.end_date).localeCompare(String(right.end_date))), [members, search, sortBy]);

  /* Reset to page 1 when the search text or other filters change */
  useEffect(() => { setPage(1); setHistoryPage(1); }, [range.from, range.to, statusFilter, search, sortBy]);

  const visibleMembers = filteredMembers.slice((page - 1) * pageSize, page * pageSize);

  const filteredHistory = useMemo(() => history
    .filter((item) => matchesSearch(item, search))
    .sort((left, right) =>
      String(right.renewal_date || '').slice(0, 10).localeCompare(String(left.renewal_date || '').slice(0, 10)) ||
      String(right.id).localeCompare(String(left.id), undefined, { numeric: true })
    ), [history, search]);

  const visibleHistory = filteredHistory.slice((historyPage - 1) * pageSize, historyPage * pageSize);

  const openRenewal = async (selected) => {
    setLoadingMemberId(selected.member_id);
    setError('');
    try {
      const response = await axios.get(`/members/${selected.member_id}`);
      const details = response.data?.data;
      if (!response.data?.success || !details) {
        throw new Error(response.data?.message || 'Unable to load the selected member details.');
      }
      const selectedMember = { ...selected, ...details, member_id: details.id };
      setEditingRenewal(null);
      renewalKeyRef.current = createRequestKey();
      const today = isoDate(new Date());
      const currentEnd = dateInputValue(details.end_date || selected.end_date);
      const startDate = currentEnd && currentEnd >= today ? nextDate(currentEnd) : today;
      const selectedPackage = packages.find((item) => String(item.id) === String(details.package_id));
      const durationDays = selectedPackage?.duration_days || details.duration_days || selected.duration_days || 30;
      const endDate = addDays(startDate, durationDays);
      setMember(selectedMember);
      setRenewalForm({
        package_id: details.package_id || 'manual',
        package_name: selectedPackage?.name || details.package_name || selected.package_name || '',
        start_date: startDate,
        duration_days: durationDays,
        new_end_date: endDate,
        membership_amount: selectedPackage?.price ?? details.membership_amount ?? selected.amount ?? 0,
        cash_amount: 0,
        online_amount: 0,
        transaction_date: today,
        payment_due_date: endDate,
        notes: '',
      });
      setModalOpen(true);
    } catch (loadError) {
      setError(loadError.response?.data?.message || loadError.message || 'Unable to load the selected member details.');
    } finally {
      setLoadingMemberId(null);
    }
  };

  const openEditRenewal = (selected) => {
    setEditingRenewal(selected);
    setMember(selected);
    setRenewalForm({
      package_id: selected.package_id || '',
      package_name: selected.package_name || '',
      start_date: dateInputValue(selected.start_date),
      duration_days: selected.duration_days || '',
      new_end_date: dateInputValue(selected.new_end_date),
      membership_amount: selected.membership_amount || 0,
      cash_amount: '',
      online_amount: '',
      transaction_date: isoDate(new Date()),
      payment_due_date: dateInputValue(selected.new_end_date),
      notes: selected.notes || '',
    });
    setModalOpen(true);
  };

  const updateRenewalPackage = (packageId) => {
    if (packageId === 'manual') {
      const durationDays = 30;
      const endDate = addDays(renewalForm.start_date, durationDays);
      setRenewalForm((previous) => ({
        ...previous,
        package_id: 'manual',
        package_name: '',
        duration_days: durationDays,
        membership_amount: 0,
        new_end_date: endDate,
        payment_due_date: endDate,
      }));
      return;
    }
    const selectedPackage = packages.find((item) => String(item.id) === String(packageId));
    const durationDays = selectedPackage?.duration_days || renewalForm.duration_days;
    const endDate = addDays(renewalForm.start_date, durationDays);
    setRenewalForm((previous) => ({
      ...previous,
      package_id: packageId,
      package_name: selectedPackage?.name || '',
      duration_days: durationDays,
      membership_amount: selectedPackage?.price ?? previous.membership_amount,
      new_end_date: endDate,
      payment_due_date: endDate,
    }));
  };

  const updateRenewalPackageDetail = (field, value) => {
    setRenewalForm((previous) => {
      const next = { ...previous, [field]: value, package_id: 'manual' };
      if (field === 'duration_days' && Number(value) >= 1) {
        next.new_end_date = addDays(next.start_date, value);
        next.payment_due_date = next.new_end_date;
      }
      return next;
    });
  };

  const handleRenew = async (event) => {
    event.preventDefault();
    const startDate = dateInputValue(renewalForm.start_date);
    const endDate = dateInputValue(renewalForm.new_end_date);
    if (!startDate || !endDate) {
      setError('Starting and ending dates must be valid dates (YYYY-MM-DD).');
      return;
    }
    if (endDate < startDate) {
      setError('Ending date cannot be before starting date.');
      return;
    }
    if (!editingRenewal && !dateInputValue(renewalForm.transaction_date)) {
      setError('Payment received date must be a valid date (YYYY-MM-DD).');
      return;
    }
    if (!member) {
      setError('Select a member before saving a renewal.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    if (editingRenewal) {
      try {
        const response = await axios.put(`/renewals/${editingRenewal.id}`, {
          start_date: renewalForm.start_date,
          new_end_date: renewalForm.new_end_date,
          notes: renewalForm.notes,
        });
        setModalOpen(false);
        setEditingRenewal(null);
        setSuccess(response.data.message || 'Renewal dates updated.');
        try {
          await loadData();
        } catch (loadError) {
          setError(loadError.response?.data?.message || 'Renewal updated, but the latest list could not be refreshed.');
        }
      } catch (saveError) {
        setError(saveError.response?.data?.message || 'Unable to update renewal dates.');
      } finally {
        setSaving(false);
      }
      return;
    }
    const popup = window.open('', '_blank');
    let response;
    try {
      response = await axios.post('/renewals', {
        member_id: member.member_id,
        package_id: renewalForm.package_id,
        package_name: renewalForm.package_name,
        membership_amount: renewalForm.membership_amount,
        start_date: renewalForm.start_date,
        duration_days: renewalForm.duration_days,
        new_end_date: renewalForm.new_end_date,
        cash_amount: renewalForm.cash_amount || 0,
        online_amount: renewalForm.online_amount || 0,
        amount: Number(renewalForm.cash_amount || 0) + Number(renewalForm.online_amount || 0),
        transaction_date: renewalForm.transaction_date,
        payment_due_date: renewalForm.payment_due_date,
        notes: renewalForm.notes,
      }, { headers: { 'Idempotency-Key': renewalKeyRef.current } });
    } catch (saveError) {
      if (popup && !popup.closed) popup.close();
      setError(saveError.response?.data?.message || 'Unable to save membership renewal.');
      setSaving(false);
      return;
    }

    renewalKeyRef.current = null;
    setModalOpen(false);
    if (response.data.duplicate) {
      if (popup && !popup.closed) popup.close();
      setWhatsappRetry(null);
      setSuccess('This renewal was already saved for this request. WhatsApp was not opened again.');
    } else {
      try {
        await prepareWhatsAppMessage(member.member_id, 'payment_received', { renewal_id: response.data.data.id }, popup);
        setWhatsappRetry(null);
        setSuccess('Payment received confirmation prepared in WhatsApp. Review it and press Send.');
      } catch (messageError) {
        if (popup && !popup.closed) popup.close();
        setWhatsappRetry({ memberId: member.member_id, renewalId: response.data.data.id, name: member.full_name });
        setSuccess(response.data.message || 'Renewal saved.');
        setError(messageError.response?.data?.message || 'Renewal saved, but WhatsApp message could not be prepared.');
      }
    }
    try {
      await loadData();
    } catch (loadError) {
      setError(loadError.response?.data?.message || 'Renewal saved, but the updated list could not be refreshed.');
    } finally {
      setSaving(false);
    }
  };

  const openRenewalReminder = async (row) => {
    const key = `${row.member_id}:renewal_reminder`;
    setWhatsappPreparing(key);
    const popup = window.open('', '_blank');
    try {
      await prepareWhatsAppMessage(row.member_id, 'renewal', {}, popup);
      setPreparedMessages((previous) => ({ ...previous, [key]: true }));
      setSuccess(`Renewal reminder prepared for ${row.full_name}. Review it in WhatsApp and press Send.`);
    } catch (messageError) {
      if (popup && !popup.closed) popup.close();
      setError(messageError.response?.data?.message || messageError.message);
    } finally {
      setWhatsappPreparing('');
    }
  };

  const openRenewalMessage = async (row) => {
    const key = `${row.member_id}:renewal`;
    setWhatsappPreparing(key);
    const popup = window.open('', '_blank');
    try {
      await prepareWhatsAppMessage(row.member_id, 'payment_received', { renewal_id: row.id }, popup);
      setSuccess(`Payment received confirmation prepared for ${row.full_name}. Review it in WhatsApp and press Send.`);
    } catch (messageError) {
      if (popup && !popup.closed) popup.close();
      setError(messageError.response?.data?.message || messageError.message);
    } finally {
      setWhatsappPreparing('');
    }
  };

  const markRenewalWhatsAppSent = async (item) => {
    setMarkingRenewalSent(item.id);
    setError('');
    try {
      const response = await axios.post('/whatsapp', {
        action: 'mark_sent',
        entity_type: 'renewal',
        id: item.id,
      });
      setHistory((previous) => previous.map((entry) =>
        entry.id === item.id ? { ...entry, ...response.data.data } : entry
      ));
      setSuccess(`WhatsApp message marked as sent for ${item.full_name}.`);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to update WhatsApp status.');
    } finally {
      setMarkingRenewalSent(null);
    }
  };

  const retryRenewalWhatsApp = async () => {
    if (!whatsappRetry) return;
    setWhatsappOpening(true);
    setError('');
    const popup = window.open('', '_blank');
    try {
      await prepareWhatsAppMessage(whatsappRetry.memberId, 'payment_received', { renewal_id: whatsappRetry.renewalId }, popup);
      setSuccess(`Payment received confirmation prepared for ${whatsappRetry.name}. Review it in WhatsApp and press Send.`);
      setWhatsappRetry(null);
    } catch (messageError) {
      if (popup && !popup.closed) popup.close();
      setError(messageError.response?.data?.message || messageError.message || 'Unable to prepare the renewal message.');
    } finally {
      setWhatsappOpening(false);
    }
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingRenewal(null);
  };

  /* Action buttons for a due row (used in table and mobile cards) */
  const renderDueActions = (row, fullWidth = false) => {
    const btn = `inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-white transition disabled:opacity-50 ${fullWidth ? 'w-full' : ''}`;
    return (
      <>
        <button
          type="button"
          onClick={() => openRenewal(row)}
          disabled={loadingMemberId === row.member_id}
          className={`${btn} bg-sky-600 hover:bg-sky-500`}
        >
          <FaSync /> {loadingMemberId === row.member_id ? 'Loading…' : 'Renew'}
        </button>
        <button
          type="button"
          onClick={() => openRenewalReminder(row)}
          disabled={whatsappPreparing === `${row.member_id}:renewal_reminder`}
          className={`${btn} bg-emerald-600 hover:bg-emerald-500`}
          aria-label={`Send renewal reminder to ${row.full_name}`}
        >
          <FaWhatsapp /> {whatsappPreparing === `${row.member_id}:renewal_reminder` ? 'Preparing…' : 'Send Renewal Reminder'}
        </button>
        {preparedMessages[`${row.member_id}:renewal_reminder`] && (
          <span className="self-center text-xs text-amber-700 dark:text-amber-300">Renewal reminder · Prepared · Pending</span>
        )}
      </>
    );
  };

  /* Full-page loader only on the first load */
  if (loading) return <Loader />;

  const modalPhoto = member ? photoFor(member) : null;

  return (
    <Layout>
      <div className="mb-6">
        <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 sm:text-3xl">Renewals</h2>
        <p className="mt-2 text-sm text-slate-500 sm:text-base">Filter upcoming and past membership end dates and save renewal history.</p>
      </div>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      {success && <Alert type="success" message={success} onClose={() => setSuccess('')} />}
      {whatsappRetry && (
        <button
          type="button"
          onClick={retryRenewalWhatsApp}
          disabled={whatsappOpening}
          className="mb-5 w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white disabled:opacity-50 sm:w-auto"
        >
          {whatsappOpening ? 'Preparing WhatsApp…' : `Open renewal WhatsApp for ${whatsappRetry.name}`}
        </button>
      )}

      {/* Filters */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2 lg:col-span-4">
          <FaSearch className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, mobile number, membership ID, package"
            aria-label="Search renewals"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className={`${filterClass} pl-11 ${refreshing ? 'pr-28' : ''}`}
          />
          {refreshing && (
            <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs text-slate-400">Updating…</span>
          )}
        </div>
        <select value={period} onChange={(event) => setPeriod(event.target.value)} className={filterClass} aria-label="Renewal period">
          <option value="all">All renewal dates</option><option value="today">Today</option><option value="tomorrow">Tomorrow</option><option value="week">This week</option><option value="month">This month</option><option value="custom">Custom date range</option>
        </select>
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className={filterClass} aria-label="Filter renewal status">
          <option value="all">All statuses</option><option value="upcoming">Upcoming</option><option value="due_today">Due today</option><option value="overdue">Overdue</option>
        </select>
        <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} className={filterClass} aria-label="Sort renewals">
          <option value="date">Renewal date</option><option value="amount">Highest amount</option>
        </select>
        <button
          type="button"
          onClick={() => {
            setSearch('');
            setPeriod('all');
            setStatusFilter('all');
            setFrom('');
            setTo('');
            setSortBy('date');
            setPage(1);
            setHistoryPage(1);
          }}
          className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-medium dark:border-slate-700"
        >
          Reset filters
        </button>
        {period === 'custom' && (
          <>
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className={filterClass} aria-label="Renewal date from" />
            <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className={filterClass} aria-label="Renewal date to" />
          </>
        )}
      </div>

      <div className="mb-3 rounded-2xl bg-sky-50 p-4 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-100 sm:text-base">
        Renewals due in the selected range: <strong>{filteredMembers.length}</strong>
        {range.from && range.to && range.from === range.to && <span> · {displayDate(range.from)}</span>}
      </div>

      {/* ===== DUE LIST ===== */}
      <div className="mb-8 overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        {/* Mobile cards */}
        <div className="divide-y divide-slate-200 dark:divide-slate-800 md:hidden">
          {!filteredMembers.length && (
            <div className="px-4 py-8 text-center text-slate-500">No members with renewal dates in this range.</div>
          )}
          {visibleMembers.map((row) => (
            <div key={row.member_id} className="grid gap-4 p-4">
              <div className="flex items-start gap-3">
                <Avatar
                  name={row.full_name}
                  src={photoFor(row)}
                  sizeClass="h-16 w-16"
                  textClass="text-xl"
                  onClick={photoFor(row) ? () => handleViewImage(photoFor(row)) : undefined}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900 dark:text-white">{row.full_name}</div>
                      <div className="text-sm text-slate-500">{row.mobile_number}</div>
                    </div>
                    <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold capitalize ${renewalStatusClass(row.renewal_status)}`}>
                      {prettyText(row.renewal_status)}
                    </span>
                  </div>
                  <div className="mt-1 text-sm text-slate-700 dark:text-slate-300">{row.package_name || '—'}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-3 text-sm dark:bg-slate-900">
                <div><div className="text-xs text-slate-500">Starts</div><div className="font-medium">{displayDate(row.start_date || row.joining_date)}</div></div>
                <div><div className="text-xs text-slate-500">Ends / Due</div><div className="font-medium">{displayDate(row.end_date)}</div></div>
                <div><div className="text-xs text-slate-500">Amount</div><div className="font-medium">₹{Number(row.amount).toFixed(2)}</div></div>
                <div><div className="text-xs text-slate-500">Due</div><div className="font-medium text-red-600">₹{Number(row.remaining_amount).toFixed(2)}</div></div>
                <div className="col-span-2"><div className="text-xs text-slate-500">Payment status</div><div className="font-medium capitalize">{prettyText(row.payment_status) || '—'}</div></div>
              </div>

              <div className="grid grid-cols-2 gap-2">{renderDueActions(row, true)}</div>
            </div>
          ))}
        </div>

        {/* Tablet / desktop table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900">
              <tr>
                <th className="px-4 py-4">Member / Phone</th><th className="px-4 py-4">Package</th><th className="px-4 py-4">Starts</th><th className="px-4 py-4">Ends / Due</th><th className="px-4 py-4">Renewal status</th><th className="px-4 py-4">Amount</th><th className="px-4 py-4">Due</th><th className="px-4 py-4">Payment status</th><th className="px-4 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {visibleMembers.map((row) => (
                <tr key={row.member_id} className="transition hover:bg-slate-50 dark:hover:bg-slate-900/50">
                  <td className="px-4 py-4">
                    <div className="flex items-center gap-3">
                      <Avatar
                        name={row.full_name}
                        src={photoFor(row)}
                        sizeClass="h-14 w-14"
                        onClick={photoFor(row) ? () => handleViewImage(photoFor(row)) : undefined}
                      />
                      <div>
                        <strong>{row.full_name}</strong>
                        <div className="text-xs text-slate-500">{row.mobile_number}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4">{row.package_name || '—'}</td>
                  <td className="px-4 py-4">{displayDate(row.start_date || row.joining_date)}</td>
                  <td className="px-4 py-4">{displayDate(row.end_date)}</td>
                  <td className="px-4 py-4">
                    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold capitalize ${renewalStatusClass(row.renewal_status)}`}>
                      {prettyText(row.renewal_status)}
                    </span>
                  </td>
                  <td className="px-4 py-4">₹{Number(row.amount).toFixed(2)}</td>
                  <td className="px-4 py-4 text-red-600">₹{Number(row.remaining_amount).toFixed(2)}</td>
                  <td className="px-4 py-4 capitalize">{prettyText(row.payment_status) || '—'}</td>
                  <td className="px-4 py-4"><div className="flex gap-2">{renderDueActions(row)}</div></td>
                </tr>
              ))}
              {!filteredMembers.length && (
                <tr><td colSpan="9" className="px-4 py-10 text-center text-slate-500">No members with renewal dates in this range.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
          <Pagination page={page} pageSize={pageSize} total={filteredMembers.length} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); setHistoryPage(1); }} />
        </div>
      </div>

      {/* ===== HISTORY ===== */}
      <h3 className="mb-3 text-lg font-semibold sm:text-xl">Completed renewal history</h3>
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        {/* Mobile cards */}
        <div className="divide-y divide-slate-200 dark:divide-slate-800 md:hidden">
          {!filteredHistory.length && <div className="px-4 py-8 text-center text-slate-500">No renewal history matches these filters.</div>}
          {visibleHistory.map((item) => (
            <div key={item.id} className="grid gap-4 p-4">
              <div className="flex items-start gap-3">
                <Avatar
                  name={item.full_name}
                  src={photoFor(item)}
                  sizeClass="h-14 w-14"
                  onClick={photoFor(item) ? () => handleViewImage(photoFor(item)) : undefined}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-slate-900 dark:text-white">{item.full_name}</div>
                  <div className="text-sm text-slate-500">{item.mobile_number}</div>
                  <div className="mt-1 text-sm text-slate-700 dark:text-slate-300">{item.package_name || '—'}</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-3 text-sm dark:bg-slate-900">
                <div><div className="text-xs text-slate-500">Renewed on</div><div className="font-medium">{displayDate(item.renewal_date)}</div></div>
                <div><div className="text-xs text-slate-500">Duration</div><div className="font-medium">{item.duration_days || '—'} days</div></div>
                <div><div className="text-xs text-slate-500">Starting</div><div className="font-medium">{displayDate(item.start_date)}</div></div>
                <div><div className="text-xs text-slate-500">Ending</div><div className="font-medium">{displayDate(item.new_end_date)}</div></div>
                <div><div className="text-xs text-slate-500">Paid / Total</div><div className="font-medium">₹{Number(item.amount).toFixed(2)} / ₹{Number(item.membership_amount || 0).toFixed(2)}</div></div>
                <div><div className="text-xs text-slate-500">Status</div><div className="font-medium capitalize">{prettyText(item.payment_status) || '—'}</div></div>
              </div>
              {Number(item.is_latest) === 1 && (
                <div className="grid gap-2">
                  {item.whatsapp_status !== 'sent' && (
                    <button
                      type="button"
                      onClick={() => openRenewalMessage(item)}
                      disabled={whatsappPreparing === `${item.member_id}:renewal`}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                    >
                      <FaWhatsapp /> {whatsappPreparing === `${item.member_id}:renewal` ? 'Preparing…' : 'Reopen draft'}
                    </button>
                  )}
                  <span className={`rounded-full px-2 py-1 text-center text-xs font-medium ${
                    item.whatsapp_status === 'sent'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                  }`}>
                    {item.whatsapp_status === 'sent' ? 'Message sent ✓' : 'Not sent yet'}
                  </span>
                  {item.whatsapp_status !== 'sent' && (
                    <button
                      type="button"
                      onClick={() => markRenewalWhatsAppSent(item)}
                      disabled={markingRenewalSent === item.id}
                      className="inline-flex w-full items-center justify-center rounded-xl bg-sky-600 px-3 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                    >
                      {markingRenewalSent === item.id ? 'Saving…' : 'Mark as Sent'}
                    </button>
                  )}
                  <button type="button" onClick={() => openEditRenewal(item)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium dark:border-slate-700">
                    <FaEdit /> Edit dates
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Tablet / desktop table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900">
              <tr>
                <th className="px-4 py-4">Renewed on</th><th className="px-4 py-4">Member</th><th className="px-4 py-4">Package</th><th className="px-4 py-4">Starting</th><th className="px-4 py-4">Ending</th><th className="px-4 py-4">Duration</th><th className="px-4 py-4">Amount</th><th className="px-4 py-4">Status</th><th className="px-4 py-4">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {visibleHistory.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-4">{displayDate(item.renewal_date)}</td>
                  <td className="px-4 py-4">
                    <div className="flex items-center gap-3">
                      <Avatar
                        name={item.full_name}
                        src={photoFor(item)}
                        sizeClass="h-12 w-12"
                        onClick={photoFor(item) ? () => handleViewImage(photoFor(item)) : undefined}
                      />
                      <div>
                        {item.full_name}
                        <div className="text-xs text-slate-500">{item.mobile_number}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4">{item.package_name || '—'}</td>
                  <td className="px-4 py-4">{displayDate(item.start_date)}</td>
                  <td className="px-4 py-4">{displayDate(item.new_end_date)}</td>
                  <td className="px-4 py-4">{item.duration_days || '—'} days</td>
                  <td className="px-4 py-4">₹{Number(item.amount).toFixed(2)} / ₹{Number(item.membership_amount || 0).toFixed(2)}</td>
                  <td className="px-4 py-4 capitalize">{prettyText(item.payment_status)}</td>
                  <td className="px-4 py-4">
                    {Number(item.is_latest) === 1 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {item.whatsapp_status !== 'sent' && (
                          <button
                            type="button"
                            onClick={() => openRenewalMessage(item)}
                            disabled={whatsappPreparing === `${item.member_id}:renewal`}
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-white disabled:opacity-50"
                          >
                            <FaWhatsapp /> {whatsappPreparing === `${item.member_id}:renewal` ? 'Preparing…' : 'Reopen draft'}
                          </button>
                        )}
                        <span className={`rounded-full px-2 py-1 text-xs font-medium ${
                          item.whatsapp_status === 'sent'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                        }`}>
                          {item.whatsapp_status === 'sent' ? 'Message sent ✓' : 'Not sent yet'}
                        </span>
                        {item.whatsapp_status !== 'sent' && (
                          <button
                            type="button"
                            onClick={() => markRenewalWhatsAppSent(item)}
                            disabled={markingRenewalSent === item.id}
                            className="rounded-xl bg-sky-600 px-3 py-2 text-white disabled:opacity-50"
                          >
                            {markingRenewalSent === item.id ? 'Saving…' : 'Mark as Sent'}
                          </button>
                        )}
                        <button type="button" onClick={() => openEditRenewal(item)} className="rounded-xl border px-3 py-2">Edit dates</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!filteredHistory.length && (
                <tr><td colSpan="9" className="px-4 py-8 text-center text-slate-500">No renewal history matches these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
          <Pagination page={historyPage} pageSize={pageSize} total={filteredHistory.length} onPageChange={setHistoryPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); setHistoryPage(1); }} />
        </div>
      </div>

      {/* Image Preview Modal */}
      <ImagePreviewModal
        isOpen={imagePreviewOpen}
        onClose={() => setImagePreviewOpen(false)}
        imageUrl={selectedImage}
        title="Member Profile Photo"
      />

      {/* Renew / Edit Modal */}
      {member && (
        <Modal isOpen={modalOpen} onClose={closeModal} title={`${editingRenewal ? 'Edit renewal dates' : 'Renew membership'} · ${member.full_name}`} size="lg">
          <form onSubmit={handleRenew} className="grid gap-4 md:grid-cols-2">
            {!editingRenewal && (
              <div className="grid gap-4 rounded-xl bg-slate-50 p-4 dark:bg-slate-900 md:col-span-2 sm:grid-cols-[auto_1fr]">
                <div className="flex justify-center sm:block">
                  <Avatar
                    name={member.full_name}
                    src={modalPhoto}
                    sizeClass="h-24 w-24"
                    textClass="text-3xl"
                    onClick={modalPhoto ? () => handleViewImage(modalPhoto) : undefined}
                  />
                </div>
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  <div><span className="text-slate-500">Member</span><div className="break-words font-semibold">{member.full_name}</div></div>
                  <div><span className="text-slate-500">Phone</span><div className="font-semibold">{member.mobile_number || '—'}</div></div>
                  <div><span className="text-slate-500">Joining date</span><div className="font-semibold">{displayDate(member.joining_date)}</div></div>
                  <div><span className="text-slate-500">Current membership</span><div className="font-semibold">{displayDate(member.start_date || member.joining_date)} – {displayDate(member.end_date)}</div></div>
                  <div><span className="text-slate-500">Current package</span><div className="font-semibold">{member.package_name || '—'}</div></div>
                  <div><span className="text-slate-500">Current membership total</span><div className="font-semibold">₹{Number(member.membership_amount || 0).toFixed(2)}</div></div>
                  <div><span className="text-slate-500">Paid to date</span><div className="font-semibold">₹{Number(member.paid_amount || 0).toFixed(2)}</div></div>
                  <div><span className="text-slate-500">Current outstanding</span><div className="font-semibold">₹{Number(member.remaining_amount || 0).toFixed(2)}</div></div>
                  <div><span className="text-slate-500">Current payment due date</span><div className="font-semibold">{displayDate(member.payment_due_date)}</div></div>
                </div>
              </div>
            )}
            {!editingRenewal && (
              <>
                <label className="text-sm">Package
                  <select value={renewalForm.package_id || 'manual'} onChange={(event) => updateRenewalPackage(event.target.value)} className={inputClass}>
                    <option value="manual">Manual / Custom Package</option>
                    {packages.map((item) => <option key={item.id} value={item.id}>{item.name} · ₹{item.price} · {item.duration_days} days</option>)}
                  </select>
                </label>
                <label className="text-sm">Package name
                  <input value={renewalForm.package_name} onChange={(event) => updateRenewalPackageDetail('package_name', event.target.value)} required className={inputClass} />
                </label>
                <label className="text-sm">Package price / membership total
                  <input type="number" min="0" step="0.01" value={renewalForm.membership_amount} onChange={(event) => updateRenewalPackageDetail('membership_amount', event.target.value)} required className={inputClass} />
                </label>
              </>
            )}
            <label className="text-sm">Starting date
              <input type="date" value={renewalForm.start_date} onChange={(event) => { const date = event.target.value; setRenewalForm((previous) => ({ ...previous, start_date: date, new_end_date: addDays(date, previous.duration_days), payment_due_date: addDays(date, previous.duration_days) })); }} required className={inputClass} />
            </label>
            <label className="text-sm">Validity (days)
              <input type="number" min="1" value={renewalForm.duration_days} onChange={(event) => updateRenewalPackageDetail('duration_days', event.target.value)} required className={inputClass} />
            </label>
            <label className="text-sm">Ending date
              <input type="date" value={renewalForm.new_end_date} onChange={(event) => { const date = event.target.value; setRenewalForm((previous) => ({ ...previous, package_id: 'manual', new_end_date: date, duration_days: previous.start_date && date ? daysBetween(previous.start_date, date) : previous.duration_days })); }} required className={inputClass} />
            </label>
            {!editingRenewal && (
              <>
                <label className="text-sm">Payment due date
                  <input type="date" value={renewalForm.payment_due_date} onChange={(event) => setRenewalForm((previous) => ({ ...previous, payment_due_date: event.target.value }))} className={inputClass} />
                </label>
                <label className="text-sm">Payment received date
                  <input type="date" value={renewalForm.transaction_date} onChange={(event) => setRenewalForm((previous) => ({ ...previous, transaction_date: event.target.value }))} required className={inputClass} />
                </label>
                <label className="text-sm">Cash received
                  <input type="number" min="0" step="0.01" value={renewalForm.cash_amount} onChange={(event) => setRenewalForm((previous) => ({ ...previous, cash_amount: event.target.value }))} className={inputClass} />
                </label>
                <label className="text-sm">Online received
                  <input type="number" min="0" step="0.01" value={renewalForm.online_amount} onChange={(event) => setRenewalForm((previous) => ({ ...previous, online_amount: event.target.value }))} className={inputClass} />
                </label>
                <p className="text-sm text-slate-500 md:col-span-2">Payment purpose: Renewal. Split cash and online amounts are saved as separate history entries under one receipt.</p>
              </>
            )}
            <label className="text-sm md:col-span-2">Notes
              <textarea rows="2" value={renewalForm.notes} onChange={(event) => setRenewalForm((previous) => ({ ...previous, notes: event.target.value }))} className={inputClass} />
            </label>
            {!editingRenewal && (
              <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-900 md:col-span-2">
                Validity: {renewalForm.duration_days || 0} days · Total: ₹{Number(renewalForm.membership_amount || 0).toFixed(2)} · Received: ₹{(Number(renewalForm.cash_amount || 0) + Number(renewalForm.online_amount || 0)).toFixed(2)} · Outstanding after payment: ₹{Math.max(Number(renewalForm.membership_amount || 0) - Number(renewalForm.cash_amount || 0) - Number(renewalForm.online_amount || 0), 0).toFixed(2)}
              </div>
            )}
            {editingRenewal && <p className="text-sm text-slate-500 md:col-span-2">Payment amounts and earlier renewal records are not changed when membership dates are edited.</p>}
            <div className="flex flex-col gap-3 sm:flex-row md:col-span-2">
              <button type="submit" disabled={saving} className="flex-1 rounded-xl bg-sky-600 px-4 py-3 font-semibold text-white disabled:opacity-50">
                {saving ? 'Saving…' : editingRenewal ? 'Save changes' : 'Save renewal'}
              </button>
              <button type="button" onClick={closeModal} className="rounded-xl border px-4 py-3">Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </Layout>
  );
};

export default Renewals;