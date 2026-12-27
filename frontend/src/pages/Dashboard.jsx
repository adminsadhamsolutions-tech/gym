import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FaDollarSign, FaUsers, FaCheckCircle, FaExclamationTriangle, FaWhatsapp, FaBell, FaClock, FaExclamationCircle } from 'react-icons/fa';
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip, Legend } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import axios, { BACKEND_ASSET_URL } from '../api/axiosConfig';
import Card from '../components/ui/Card';
import Layout from '../components/layout/Layout';
import Loader from '../components/ui/Loader';
import Alert from '../components/ui/Alert';
import Modal from '../components/ui/Modal';
import { prepareWhatsAppMessage } from '../utils/whatsapp';

const localDate = (date = new Date()) => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const addDays = (date, days) => {
  const result = new Date(`${date}T00:00:00`);
  result.setDate(result.getDate() + days);
  return localDate(result);
};

const buildAssetUrl = (assetPath) =>
  `${BACKEND_ASSET_URL.replace(/\/+$/, '')}/${String(assetPath).replace(/^\/+/, '')}`;

const RenewalAvatar = ({ member }) => {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [member.photo]);

  const initial = (member.full_name || '?').charAt(0).toUpperCase();
  const avatarClass = 'h-12 w-12 shrink-0 rounded-2xl';

  if (!member.photo || imageFailed) {
    return (
      <div className={`${avatarClass} flex items-center justify-center bg-slate-200 text-base font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300`}>
        {initial}
      </div>
    );
  }

  return (
    <img
      src={buildAssetUrl(member.photo)}
      alt={`${member.full_name} profile`}
      loading="lazy"
      onError={() => setImageFailed(true)}
      className={`${avatarClass} aspect-square bg-slate-200 object-cover object-top dark:bg-slate-800`}
    />
  );
};

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const Dashboard = () => {
  const navigate = useNavigate();
  const [members, setMembers] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sendingWhatsapp, setSendingWhatsapp] = useState(null);
  const [successMessage, setSuccessMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [openedAlerts, setOpenedAlerts] = useState([]);
  const [renewalPanelOpen, setRenewalPanelOpen] = useState(false);
  const [today, setToday] = useState(localDate);

  useEffect(() => {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timeout = setTimeout(() => setToday(localDate()), nextMidnight.getTime() - now.getTime());
    return () => clearTimeout(timeout);
  }, [today]);

  useEffect(() => {
    const loadData = async () => {
      try {
        const [membersRes, paymentsRes] = await Promise.all([
          axios.get('/members'),
          axios.get('/payments')
        ]);
        setMembers(membersRes.data.data || []);
        setPayments(paymentsRes.data.data || []);
        try {
          const savedInitiated = JSON.parse(localStorage.getItem('gymRenewalWhatsappInitiated') || '[]');
          if (Array.isArray(savedInitiated)) setOpenedAlerts(savedInitiated);
        } catch {
          setOpenedAlerts([]);
        }
      } catch (error) {
        console.error(error);
        setLoadError('Unable to load dashboard data.');
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, []);

  const handleSendExpiryAlert = async (member) => {
    setSendingWhatsapp(member.id);
    try {
      const popup = window.open('', '_blank');
      await prepareWhatsAppMessage(member.id, 'renewal', {}, popup);
      setOpenedAlerts((previous) => {
        const next = previous.includes(member.id) ? previous : [...previous, member.id];
        localStorage.setItem('gymRenewalWhatsappInitiated', JSON.stringify(next));
        return next;
      });
      setSuccessMessage('WhatsApp was opened with the renewal reminder. Status is frontend-only; press Send in WhatsApp to deliver it.');
    } catch (error) {
      setLoadError(error.response?.data?.message || error.message || 'Unable to prepare WhatsApp reminder.');
    } finally {
      setSendingWhatsapp(null);
    }
  };

  const stats = useMemo(() => {
    const now = new Date();
    const total = members.length;
    const active = members.filter((member) => (member.start_date || member.joining_date) <= today && member.end_date >= today).length;
    const expired = members.filter((member) => member.end_date < today).length;
    const pendingMembers = members.filter((member) => Number(member.remaining_amount) > 0);
    const outstanding = pendingMembers.reduce((sum, member) => sum + Number(member.remaining_amount), 0);
    const todayRevenue = payments
      .filter((pay) => String(pay.transaction_date || '').slice(0, 10) === today)
      .reduce((sum, pay) => sum + Number(pay.amount), 0);
    const monthlyRevenue = payments
      .filter((pay) => {
        if (!pay.transaction_date) return false;
        const date = new Date(`${pay.transaction_date}T00:00:00`);
        return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
      })
      .reduce((sum, pay) => sum + Number(pay.amount), 0);

    const lastRenewalDate = addDays(today, 10);
    const expiryAlerts = members
      .filter((member) => {
        const endDate = String(member.end_date || '').slice(0, 10);
        return /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate >= today && endDate <= lastRenewalDate;
      })
      .sort((left, right) => String(left.end_date).slice(0, 10).localeCompare(String(right.end_date).slice(0, 10)));

    return { total, active, expired, todayRevenue, monthlyRevenue, expiryAlerts, pendingMembers, outstanding };
  }, [members, payments, today]);

  const chartData = {
    labels: ['Active', 'Expired'],
    datasets: [
      {
        label: 'Member Status',
        data: [stats.active, stats.expired],
        backgroundColor: ['#10b981', '#ef4444'],
      },
    ],
  };

  if (loading) return <Loader />;

  return (
    <Layout>
      {successMessage && (
        <Alert type="success" message={successMessage} onClose={() => setSuccessMessage('')} />
      )}
      {loadError && <Alert type="error" message={loadError} onClose={() => setLoadError('')} />}

      <div className="mb-6">
        <h2 className="text-3xl font-semibold text-slate-900 dark:text-slate-100">Dashboard</h2>
        <p className="mt-2 text-slate-500 dark:text-slate-400">Welcome to your Gym ERP system. Monitor your memberships and revenue at a glance.</p>
      </div>

      <div className="grid gap-6 xl:grid-cols-5 mb-6">
        <button 
          onClick={() => navigate('/members')}
          className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950 cursor-pointer hover:shadow-lg transition-shadow text-left"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400 mb-3">Total Members</p>
              <p className="text-4xl font-semibold text-slate-900 dark:text-slate-100">{stats.total}</p>
            </div>
            <FaUsers className="text-4xl text-sky-600 dark:text-orange-400" />
          </div>
        </button>
        <button 
          onClick={() => navigate('/members')}
          className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950 cursor-pointer hover:shadow-lg transition-shadow text-left"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400 mb-3">Active Members</p>
              <p className="text-4xl font-semibold text-emerald-600 dark:text-emerald-400">{stats.active}</p>
            </div>
            <FaCheckCircle className="text-4xl text-emerald-600 dark:text-emerald-400" />
          </div>
        </button>
        <button 
          onClick={() => navigate('/renewals')}
          className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950 cursor-pointer hover:shadow-lg transition-shadow text-left"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400 mb-3">Expired Members</p>
              <p className="text-4xl font-semibold text-red-600 dark:text-red-400">{stats.expired}</p>
            </div>
            <FaExclamationTriangle className="text-4xl text-red-600 dark:text-red-400" />
          </div>
        </button>
        <button 
          onClick={() => navigate('/payments')}
          className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950 cursor-pointer hover:shadow-lg transition-shadow text-left"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400 mb-3">Today Collection</p>
              <p className="text-4xl font-semibold text-sky-600 dark:text-orange-400">₹{stats.todayRevenue.toFixed(2)}</p>
            </div>
            <FaDollarSign className="text-4xl text-sky-600 dark:text-orange-400" />
          </div>
        </button>
        <button
          onClick={() => navigate('/payments/pending')}
          className="rounded-3xl border border-red-200 bg-white p-6 shadow-soft dark:border-red-900 dark:bg-slate-950 cursor-pointer hover:shadow-lg transition-shadow text-left"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400 mb-3">Outstanding</p>
              <p className="text-3xl font-semibold text-red-600 dark:text-red-400">₹{stats.outstanding.toFixed(2)}</p>
              <p className="mt-1 text-xs text-slate-500">{stats.pendingMembers.length} members</p>
            </div>
            <FaExclamationCircle className="text-3xl text-red-600 dark:text-red-400" />
          </div>
        </button>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3 mb-6">
        <Card title="Monthly Revenue" value={`₹${stats.monthlyRevenue.toFixed(2)}`} variant="accent">
          <p className="text-sm text-slate-900 dark:text-slate-950">Revenue from cash and online payments this month.</p>
        </Card>
        <div className="xl:col-span-2 rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="text-sm uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">Performance</p>
              <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Member Status Distribution</h2>
            </div>
          </div>
          <Bar data={chartData} options={{ responsive: true, plugins: { legend: { display: false } } }} />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        {/* Recent Payments */}
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <FaDollarSign className="text-sky-600 dark:text-orange-400" />
              <div>
                <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Recent Payments</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Latest transactions</p>
              </div>
            </div>
            <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">Latest 5</span>
          </div>
          <div className="space-y-3">
            {payments.length > 0 ? payments.slice(0, 5).map((item) => (
              <div key={item.id} className="rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-50 to-white p-4 dark:border-slate-700 dark:from-slate-900 dark:to-slate-800">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex-1">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{item.member_name || 'Member'}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      <FaClock className="inline mr-1" size={10} />
                      {item.transaction_date ? new Date(`${item.transaction_date}T00:00:00`).toLocaleDateString('en-IN') : 'Date unknown'} • {item.type === 'cash' ? 'Cash' : 'Online'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">₹{item.amount}</div>
                  </div>
                </div>
              </div>
            )) : (
              <p className="text-center py-8 text-slate-500 dark:text-slate-400">No payments yet</p>
            )}
          </div>
        </div>

        {/* Expiry & Renewal Alerts */}
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <FaBell className="text-yellow-600 dark:text-yellow-400" />
              <div>
                <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                  Upcoming Renewals
                  <span className="ml-2 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-sky-100 px-2 text-sm font-semibold text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                    {stats.expiryAlerts.length}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Today through the next 10 days</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRenewalPanelOpen(true)}
              disabled={stats.expiryAlerts.length === 0}
              className="inline-flex items-center gap-2 rounded-2xl bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FaWhatsapp />
              Renewal Message / Alert Sent
              {stats.expiryAlerts.length > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white/20 px-1.5 text-[11px]">
                  {stats.expiryAlerts.length}
                </span>
              )}
            </button>
          </div>
          <div className="space-y-3">
            {stats.expiryAlerts.length > 0 ? stats.expiryAlerts.map((member) => {
              const endDate = String(member.end_date).slice(0, 10);
              const daysLeft = Math.ceil((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
              const isUrgent = daysLeft <= 3;
              return (
                <div 
                  key={member.id} 
                  className={`rounded-2xl border p-4 ${isUrgent 
                    ? 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950' 
                    : 'border-yellow-300 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-950'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex-1">
                      <p className={`font-semibold ${isUrgent ? 'text-red-900 dark:text-red-200' : 'text-yellow-900 dark:text-yellow-200'}`}>
                        {member.full_name}
                      </p>
                      <p className={`text-xs mt-1 ${isUrgent ? 'text-red-700 dark:text-red-300' : 'text-yellow-700 dark:text-yellow-300'}`}>
                        <FaClock className="inline mr-1" size={10} />
                        {daysLeft === 0 ? 'Expires today' : `Expires in ${daysLeft} days`} • {new Date(`${endDate}T00:00:00`).toLocaleDateString('en-IN')}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                      openedAlerts.includes(member.id)
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}>
                      {openedAlerts.includes(member.id) ? 'Sent' : 'Not Sent'}
                    </span>
                  </div>
                </div>
              );
            }) : (
              <div className="text-center py-8">
                <FaCheckCircle className="inline text-4xl text-emerald-600 dark:text-emerald-400 mb-2" />
                <p className="text-slate-500 dark:text-slate-400">No membership expiry alerts</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <Modal
        isOpen={renewalPanelOpen}
        onClose={() => setRenewalPanelOpen(false)}
        title="Next 10 Days Renewal WhatsApp"
        size="xl"
      >
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900">
            <p className="text-xs uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Total members</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">{stats.expiryAlerts.length}</p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950">
            <p className="text-xs uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-300">Sent</p>
            <p className="mt-1 text-2xl font-semibold text-emerald-700 dark:text-emerald-300">
              {stats.expiryAlerts.filter((member) => openedAlerts.includes(member.id)).length}
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950">
            <p className="text-xs uppercase tracking-[0.18em] text-amber-700 dark:text-amber-300">Not Sent</p>
            <p className="mt-1 text-2xl font-semibold text-amber-700 dark:text-amber-300">
              {stats.expiryAlerts.filter((member) => !openedAlerts.includes(member.id)).length}
            </p>
          </div>
        </div>

        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          “Sent” means the WhatsApp action was initiated in this browser. It is not delivery confirmation.
        </p>

        <div className="space-y-3">
          {stats.expiryAlerts.map((member) => {
            const endDate = String(member.end_date).slice(0, 10);
            const daysLeft = Math.ceil((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
            const isSent = openedAlerts.includes(member.id);
            return (
              <div key={member.id} className="grid gap-4 rounded-2xl border border-slate-200 p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center dark:border-slate-700">
                <div className="flex min-w-0 items-center gap-3">
                  <RenewalAvatar member={member} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{member.full_name}</p>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        isSent
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                      }`}>
                        {isSent ? 'Sent' : 'Not Sent'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      {member.mobile_number || 'Phone unavailable'} · {member.package_name || 'Membership'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Expires {new Date(`${endDate}T00:00:00`).toLocaleDateString('en-IN')} · {daysLeft === 0 ? 'Today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSendExpiryAlert(member)}
                  disabled={sendingWhatsapp === member.id}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 md:w-auto"
                >
                  <FaWhatsapp />
                  {sendingWhatsapp === member.id ? 'Opening…' : 'WhatsApp'}
                </button>
              </div>
            );
          })}
        </div>
      </Modal>
    </Layout>
  );
};

export default Dashboard;
