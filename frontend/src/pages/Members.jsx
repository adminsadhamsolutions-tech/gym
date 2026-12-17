import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaPlus, FaSearch, FaTrashAlt, FaEdit, FaWhatsapp, FaEye, FaCheckCircle, FaExclamationTriangle, FaRedo } from 'react-icons/fa';
import axios, { BACKEND_ASSET_URL } from '../api/axiosConfig';
import Layout from '../components/layout/Layout';
import Loader from '../components/ui/Loader';
import Alert from '../components/ui/Alert';
import ImagePreviewModal from '../components/ui/ImagePreviewModal';
import Modal from '../components/ui/Modal';
import Pagination from '../components/ui/Pagination';
import { prepareWhatsAppMessage } from '../utils/whatsapp';

const ALERT_STORAGE_KEY = 'member_alert_status';

const loadAlertStatus = () => {
  try {
    return JSON.parse(localStorage.getItem(ALERT_STORAGE_KEY)) || {};
  } catch {
    return {};
  }
};

const localDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const formatDate = (value) => {
  if (!value) return '-';
  const text = String(value).slice(0, 10);
  const date = new Date(`${text}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString('en-IN');
};

const getStatus = (member, today) => {
  const start = member.start_date || member.joining_date;
  const active = start <= today && member.end_date >= today;
  const upcoming = start > today;
  const expired = !active && !upcoming;
  const daysLeft = Math.ceil(
    (Date.parse(`${member.end_date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000
  );
  return { active, upcoming, expired, daysLeft };
};

const statusBadgeClass = ({ active, upcoming }) => {
  if (active) return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  if (upcoming) return 'bg-sky-500/15 text-sky-700 dark:text-sky-300';
  return 'bg-red-500/15 text-red-700 dark:text-red-300';
};

const statusLabel = ({ active, upcoming }) => (active ? 'Active' : upcoming ? 'Upcoming' : 'Expired');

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

const Members = () => {
  const [members, setMembers] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [sendingWhatsapp, setSendingWhatsapp] = useState(null);
  const [imagePreviewOpen, setImagePreviewOpen] = useState(false);
  const [selectedImage, setSelectedImage] = useState('');
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState(null);
  const [memberPayments, setMemberPayments] = useState([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [alertStatus, setAlertStatus] = useState(loadAlertStatus);
  const [sortBy, setSortBy] = useState('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    const fetchMembers = async () => {
      try {
        const response = await axios.get('/members');
        if (!response.data?.success || !Array.isArray(response.data.data)) {
          throw new Error(response.data?.message || 'The members API returned an invalid response.');
        }
        setMembers(response.data.data);
      } catch (err) {
        setError(err.response?.data?.message || err.message || 'Could not load member data.');
      } finally {
        setLoading(false);
      }
    };
    fetchMembers();
  }, []);

  /* Persist reminder status so it survives refresh */
  useEffect(() => {
    try {
      localStorage.setItem(ALERT_STORAGE_KEY, JSON.stringify(alertStatus));
    } catch {
      /* storage unavailable, ignore */
    }
  }, [alertStatus]);

  /* Returns 'opened' | 'sent' | null. Resets if the due amount changed since the alert. */
  const getAlertState = (member) => {
    const entry = alertStatus[member.id];
    if (!entry) return null;
    if (entry.remaining !== String(member.remaining_amount)) return null;
    return entry.state;
  };

  const setAlertState = (member, state) => {
    setAlertStatus((previous) => ({
      ...previous,
      [member.id]: {
        state,
        remaining: String(member.remaining_amount),
        at: new Date().toISOString(),
      },
    }));
  };

  const filteredMembers = useMemo(() => {
    const today = localDate();
    const term = search.toLowerCase();

    const filtered = members.filter((member) => {
      const matchesSearch = [member.full_name, member.mobile_number, member.package_name].some((value) =>
        value?.toLowerCase().includes(term)
      );
      const { active, expired, upcoming } = getStatus(member, today);
      const statusMatch =
        statusFilter === 'all' ||
        (statusFilter === 'active' && active) ||
        (statusFilter === 'expired' && expired) ||
        (statusFilter === 'upcoming' && upcoming);
      return matchesSearch && statusMatch;
    });

    return filtered.sort((left, right) => {
      if (sortBy === 'name') return left.full_name.localeCompare(right.full_name);
      if (sortBy === 'end_date') return left.end_date.localeCompare(right.end_date);
      if (sortBy === 'due') return Number(right.remaining_amount) - Number(left.remaining_amount);
      return Number(right.id) - Number(left.id);
    });
  }, [members, search, statusFilter, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, sortBy]);

  const visibleMembers = filteredMembers.slice((page - 1) * pageSize, page * pageSize);

  const handleDelete = async (id) => {
    if (!window.confirm('Archive this member? Their payment and renewal history will be retained.')) return;
    try {
      await axios.delete(`/members/${id}`);
      setMembers((previous) => previous.filter((item) => item.id !== id));
      setSuccessMessage('Member archived. Payment and renewal history has been retained.');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to delete member.');
    }
  };

  const handleSendExpiryAlert = async (member) => {
    setSendingWhatsapp(member.id);
    setError('');
    const popup = window.open('', '_blank');
    try {
      await prepareWhatsAppMessage(member.id, 'pending_payment', {}, popup);
      setAlertState(member, 'opened');
      setSuccessMessage(
        `WhatsApp opened for ${member.full_name}. Send it there, then come back and click "Mark as Sent".`
      );
    } catch (err) {
      if (popup && !popup.closed) popup.close();
      setError(err.response?.data?.message || err.message || 'Unable to prepare WhatsApp reminder.');
    } finally {
      setSendingWhatsapp(null);
    }
  };

  const handleMarkSent = (member) => {
    setAlertState(member, 'sent');
    setSuccessMessage(`Reminder marked as sent for ${member.full_name}.`);
  };

  const buildAssetUrl = (assetPath) =>
    `${BACKEND_ASSET_URL.replace(/\/+$/, '')}/${String(assetPath).replace(/^\/+/, '')}`;

  const handleViewDetails = async (member) => {
    setSelectedMember(member);
    setMemberPayments([]);
    setPaymentsLoading(true);
    setDetailsModalOpen(true);
    try {
      const response = await axios.get(`/payments/${member.id}`);
      setMemberPayments(response.data.data || []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load payment history.');
    } finally {
      setPaymentsLoading(false);
    }
  };

  const handleViewImage = (member) => {
    if (member.photo) {
      setSelectedImage(buildAssetUrl(member.photo));
      setImagePreviewOpen(true);
    }
  };

  /* WhatsApp reminder controls: Alert -> (amber) Not sent yet + Mark as Sent -> (green) Sent */
  const renderAlertControls = (member, status, fullWidth = false) => {
    const showAlert = status.expired && Number(member.remaining_amount) > 0;
    if (!showAlert) return null;

    const state = getAlertState(member);
    const sending = sendingWhatsapp === member.id;
    const btn = `inline-flex items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-xs font-medium transition ${
      fullWidth ? 'w-full' : ''
    }`;
    const wrapper = fullWidth ? 'col-span-2 grid gap-2' : 'flex flex-wrap items-center gap-2';

    if (!state) {
      return (
        <div className={wrapper}>
          <button
            onClick={() => handleSendExpiryAlert(member)}
            disabled={sending}
            className={`${btn} bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50`}
          >
            <FaWhatsapp /> {sending ? 'Opening...' : 'Alert'}
          </button>
        </div>
      );
    }

    if (state === 'opened') {
      return (
        <div className={wrapper}>
          <span className="inline-flex items-center justify-center gap-2 rounded-2xl border border-amber-400/60 bg-amber-500/15 px-3 py-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            <FaExclamationTriangle /> Not sent yet
          </span>
          <div className={fullWidth ? 'grid grid-cols-2 gap-2' : 'flex gap-2'}>
            <button
              onClick={() => handleMarkSent(member)}
              className={`${btn} bg-emerald-600 text-white hover:bg-emerald-500`}
            >
              <FaCheckCircle /> Mark as Sent
            </button>
            <button
              onClick={() => handleSendExpiryAlert(member)}
              disabled={sending}
              className={`${btn} bg-slate-200 text-slate-700 hover:bg-slate-300 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700`}
            >
              <FaRedo /> {sending ? 'Opening...' : 'Resend'}
            </button>
          </div>
        </div>
      );
    }

    /* state === 'sent' */
    return (
      <div className={wrapper}>
        <span className="inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <FaCheckCircle /> Message sent
        </span>
        <button
          onClick={() => handleSendExpiryAlert(member)}
          disabled={sending}
          className={`${btn} bg-slate-200 text-slate-700 hover:bg-slate-300 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700`}
        >
          <FaRedo /> {sending ? 'Opening...' : 'Resend'}
        </button>
      </div>
    );
  };

  /* Shared action buttons (used in both table and mobile cards) */
  const renderActions = (member, status, fullWidth = false) => {
    const btn = `inline-flex items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-xs font-medium transition ${
      fullWidth ? 'w-full' : ''
    }`;

    return (
      <>
        <button
          onClick={() => handleViewDetails(member)}
          className={`${btn} bg-blue-600 text-white hover:bg-blue-500`}
        >
          <FaEye /> Details
        </button>
        <Link
          to={`/members/edit/${member.id}`}
          className={`${btn} bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700`}
        >
          <FaEdit /> Edit
        </Link>
        {renderAlertControls(member, status, fullWidth)}
        <button
          onClick={() => handleDelete(member.id)}
          className={`${btn} bg-red-600 text-white hover:bg-red-500 ${fullWidth ? 'col-span-2' : ''}`}
        >
          <FaTrashAlt /> Delete
        </button>
      </>
    );
  };

  if (loading) return <Loader />;

  const today = localDate();
  const selectedStatus = selectedMember ? getStatus(selectedMember, today) : null;
  const inputClass =
    'w-full rounded-3xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white';

  return (
    <Layout>
      {/* Header */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 sm:text-3xl">Members</h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 sm:text-base">
            Manage active and expired memberships, payments, and member data.
          </p>
        </div>
        <Link
          to="/members/new"
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-sky-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 dark:bg-orange-500 dark:hover:bg-orange-400 sm:w-auto"
        >
          <FaPlus /> Add Member
        </Link>
      </div>

      {/* Alerts */}
      {successMessage && <Alert type="success" message={successMessage} onClose={() => setSuccessMessage('')} />}
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}

      <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
        {filteredMembers.length} matching members · {members.length} loaded
      </p>

      {/* Filters */}
      <div className="mb-6 grid gap-3 md:grid-cols-[1fr_180px_200px]">
        <div className="relative">
          <FaSearch className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search members, package, or phone"
            className={`${inputClass} pl-12`}
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass} aria-label="Filter by status">
          <option value="all">All Status</option>
          <option value="active">Active</option>
          <option value="expired">Expired</option>
          <option value="upcoming">Upcoming</option>
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className={inputClass} aria-label="Sort members">
          <option value="newest">Newest first</option>
          <option value="name">Name A–Z</option>
          <option value="end_date">Ending date</option>
          <option value="due">Highest balance due</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-soft dark:border-slate-800 dark:bg-slate-950">
        {/* ===== MOBILE: cards ===== */}
        <div className="divide-y divide-slate-200 dark:divide-slate-800 md:hidden">
          {filteredMembers.length === 0 && (
            <div className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">No member matches the filter.</div>
          )}
          {visibleMembers.map((member) => {
            const status = getStatus(member, today);
            const totalPayment = (Number(member.cash_payment) || 0) + (Number(member.online_payment) || 0);

            return (
              <div key={member.id} className="grid gap-4 p-4">
                <div className="flex items-start gap-3">
                  <Avatar
                    name={member.full_name}
                    src={member.photo ? buildAssetUrl(member.photo) : null}
                    sizeClass="h-16 w-16"
                    textClass="text-xl"
                    onClick={member.photo ? () => handleViewImage(member) : undefined}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900 dark:text-white">{member.full_name}</div>
                        <div className="text-sm text-slate-500 dark:text-slate-400">{member.mobile_number}</div>
                      </div>
                      <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${statusBadgeClass(status)}`}>
                        {statusLabel(status)}
                      </span>
                    </div>
                    <div className="mt-1 text-sm text-slate-700 dark:text-slate-300">{member.package_name}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-3 text-sm dark:bg-slate-900">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">From</div>
                    <div className="font-medium text-slate-900 dark:text-white">
                      {formatDate(member.start_date || member.joining_date)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">To</div>
                    <div className="font-medium text-slate-900 dark:text-white">{formatDate(member.end_date)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Paid</div>
                    <div className="font-medium text-slate-900 dark:text-white">₹{totalPayment}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Due</div>
                    <div className="font-medium text-red-600 dark:text-red-400">₹{member.remaining_amount}</div>
                  </div>
                  {status.expired && status.daysLeft < 0 && (
                    <div className="col-span-2 text-xs font-medium text-red-600 dark:text-red-400">
                      Expired {Math.abs(status.daysLeft)} days ago
                    </div>
                  )}
                  {status.active && status.daysLeft <= 10 && (
                    <div className="col-span-2 text-xs font-medium text-yellow-600 dark:text-yellow-400">
                      {status.daysLeft} days left
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">{renderActions(member, status, true)}</div>
              </div>
            );
          })}
        </div>

        {/* ===== TABLET / DESKTOP: table ===== */}
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-full divide-y divide-slate-200 text-left dark:divide-slate-800">
            <thead className="bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-300">
              <tr>
                <th className="px-6 py-4 font-semibold">Member</th>
                <th className="px-6 py-4 font-semibold">Package</th>
                <th className="px-6 py-4 font-semibold">Membership Dates</th>
                <th className="px-6 py-4 font-semibold">Payment Info</th>
                <th className="px-6 py-4 font-semibold">Status</th>
                <th className="px-6 py-4 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-900 dark:divide-slate-800 dark:text-slate-200">
              {filteredMembers.length === 0 && (
                <tr>
                  <td colSpan="6" className="px-6 py-8 text-center text-slate-500 dark:text-slate-400">
                    No member matches the filter.
                  </td>
                </tr>
              )}
              {visibleMembers.map((member) => {
                const status = getStatus(member, today);
                const totalPayment = (Number(member.cash_payment) || 0) + (Number(member.online_payment) || 0);

                return (
                  <tr key={member.id} className="transition hover:bg-slate-50 dark:hover:bg-slate-900/50">
                    <td className="px-6 py-5">
                      <div className="flex items-center gap-4">
                        <Avatar
                          name={member.full_name}
                          src={member.photo ? buildAssetUrl(member.photo) : null}
                          sizeClass="h-14 w-14"
                          onClick={member.photo ? () => handleViewImage(member) : undefined}
                        />
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{member.full_name}</div>
                          <div className="text-sm text-slate-500 dark:text-slate-400">{member.mobile_number}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-5 text-slate-900 dark:text-slate-200">{member.package_name}</td>
                    <td className="px-6 py-5">
                      <div className="text-sm">
                        <div className="font-medium text-slate-900 dark:text-white">
                          From: {formatDate(member.start_date || member.joining_date)}
                        </div>
                        <div className="text-slate-600 dark:text-slate-400">To: {formatDate(member.end_date)}</div>
                        {status.expired && status.daysLeft < 0 && (
                          <div className="mt-1 font-medium text-red-600 dark:text-red-400">
                            Expired {Math.abs(status.daysLeft)} days ago
                          </div>
                        )}
                        {status.active && status.daysLeft <= 10 && (
                          <div className="mt-1 font-medium text-yellow-600 dark:text-yellow-400">
                            {status.daysLeft} days left
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-5">
                      <div className="text-sm">
                        <div className="font-medium text-slate-900 dark:text-white">Paid: ₹{totalPayment}</div>
                        <div className="font-medium text-red-600 dark:text-red-400">Due: ₹{member.remaining_amount}</div>
                      </div>
                    </td>
                    <td className="px-6 py-5">
                      <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusBadgeClass(status)}`}>
                        {statusLabel(status)}
                      </span>
                    </td>
                    <td className="px-6 py-5">
                      <div className="flex flex-wrap items-center gap-2">{renderActions(member, status)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
          <Pagination
            page={page}
            pageSize={pageSize}
            total={filteredMembers.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      </div>

      {/* Image Preview Modal */}
      <ImagePreviewModal
        isOpen={imagePreviewOpen}
        onClose={() => setImagePreviewOpen(false)}
        imageUrl={selectedImage}
        title="Member Profile Photo"
      />

      {/* Member Details Modal */}
      {selectedMember && (
        <Modal
          isOpen={detailsModalOpen}
          onClose={() => setDetailsModalOpen(false)}
          title={`Member Details - ${selectedMember.full_name}`}
          size="md"
        >
          <div className="grid gap-6">
            {/* Profile Photo */}
            {selectedMember.photo && (
              <div className="flex justify-center">
                <Avatar
                  name={selectedMember.full_name}
                  src={buildAssetUrl(selectedMember.photo)}
                  sizeClass="h-28 w-28 sm:h-36 sm:w-36"
                  textClass="text-4xl"
                  onClick={() => handleViewImage(selectedMember)}
                />
              </div>
            )}

            {/* Contact Info */}
            <div className="grid gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Contact Information</h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">Name</div>
                  <div className="break-words font-medium text-slate-900 dark:text-white">{selectedMember.full_name}</div>
                </div>
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">Phone</div>
                  <div className="font-medium text-slate-900 dark:text-white">{selectedMember.mobile_number}</div>
                </div>
              </div>
            </div>

            {/* Membership Info */}
            <div className="grid gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Membership Information</h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">Package</div>
                  <div className="font-medium text-slate-900 dark:text-white">{selectedMember.package_name}</div>
                </div>
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">Status</div>
                  <div className={`font-medium ${
                    selectedStatus.expired
                      ? 'text-red-600 dark:text-red-400'
                      : selectedStatus.upcoming
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}>
                    {statusLabel(selectedStatus)}
                  </div>
                </div>
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">Start Date</div>
                  <div className="font-medium text-slate-900 dark:text-white">
                    {formatDate(selectedMember.start_date || selectedMember.joining_date)}
                  </div>
                </div>
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">End Date</div>
                  <div className="font-medium text-slate-900 dark:text-white">{formatDate(selectedMember.end_date)}</div>
                </div>
              </div>
            </div>

            {/* Payment Info */}
            <div className="grid gap-4">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Payment Information</h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">Cash Payment</div>
                  <div className="font-medium text-slate-900 dark:text-white">₹{selectedMember.cash_payment || 0}</div>
                </div>
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">Online Payment</div>
                  <div className="font-medium text-slate-900 dark:text-white">₹{selectedMember.online_payment || 0}</div>
                </div>
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">Total Paid</div>
                  <div className="font-medium text-emerald-600 dark:text-emerald-400">
                    ₹{(Number(selectedMember.cash_payment) || 0) + (Number(selectedMember.online_payment) || 0)}
                  </div>
                </div>
                <div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">Amount Due</div>
                  <div className="font-medium text-red-600 dark:text-red-400">₹{selectedMember.remaining_amount}</div>
                </div>
              </div>

              <div className="grid gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Payment history</h3>
                {paymentsLoading ? (
                  <p className="text-sm text-slate-500">Loading payment history…</p>
                ) : memberPayments.length ? (
                  memberPayments.map((payment) => (
                    <div
                      key={payment.id}
                      className="grid gap-1 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-900 sm:flex sm:flex-wrap sm:justify-between sm:gap-2"
                    >
                      <span className="break-words">
                        {payment.transaction_date ? formatDate(payment.transaction_date) : 'Date unknown'} ·{' '}
                        {String(payment.payment_purpose || 'membership').replace('_', ' ')} · {payment.type}
                      </span>
                      <span className="font-semibold">₹{Number(payment.amount).toFixed(2)}</span>
                      <span className="text-slate-500">
                        Balance{' '}
                        {payment.remaining_amount === null
                          ? 'not recorded (legacy)'
                          : `₹${Number(payment.remaining_amount).toFixed(2)}`}
                        {payment.due_date ? ` · Due ${formatDate(payment.due_date)}` : ''}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-slate-500">No payment history recorded.</p>
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </Layout>
  );
};

export default Members;