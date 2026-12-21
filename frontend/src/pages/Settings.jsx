import { useEffect, useMemo, useState } from 'react';
import axios from '../api/axiosConfig';
import Layout from '../components/layout/Layout';
import Alert from '../components/ui/Alert';
import Loader from '../components/ui/Loader';
import { FaWhatsapp } from 'react-icons/fa';
import { buildWhatsAppUrl, normalizePhoneNumber } from '../utils/whatsappHelpers';
import { PENDING_PAYMENT_TEMPLATE } from '../utils/whatsapp';

const formatDate = (value) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-IN') : '—';
const pendingPaymentTemplate = {
  template_key: 'pending_payment',
  name: 'Payment Pending Reminder',
  body: PENDING_PAYMENT_TEMPLATE,
  isLocalFallback: true,
};

const Settings = () => {
  const [templates, setTemplates] = useState([]);
  const [members, setMembers] = useState([]);
  const [selectedKey, setSelectedKey] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    Promise.all([axios.get('/settings/templates'), axios.get('/members')])
      .then(([templateResponse, memberResponse]) => {
        const rows = templateResponse.data.data || [];
        const hasPendingPaymentTemplate = rows.some((item) => item.template_key === 'pending_payment');
        const availableTemplates = hasPendingPaymentTemplate ? rows : [...rows, pendingPaymentTemplate];
        setTemplates(availableTemplates);
        setSelectedKey(availableTemplates[0]?.template_key || '');
        setBody(availableTemplates[0]?.body || '');
        setMembers(memberResponse.data.data || []);
      })
      .catch((loadError) => setError(loadError.response?.data?.message || 'Unable to load message templates. Apply the database migration and try again.'))
      .finally(() => setLoading(false));
  }, []);

  const selectedTemplate = templates.find((item) => item.template_key === selectedKey);
  const preview = useMemo(() => {
    const member = members.find((item) => String(item.id) === String(selectedMemberId));
    if (!member) return body;
    const values = {
      name: member.full_name,
      phone: member.mobile_number,
      amount: Number(selectedKey === 'pending_payment'
        ? member.remaining_amount || 0
        : member.remaining_amount || member.membership_amount || 0).toFixed(2),
      package: member.package_name || '—',
      joining_date: formatDate(member.joining_date),
      start_date: formatDate(member.start_date || member.joining_date),
      end_date: formatDate(member.end_date),
      due_date: formatDate(member.payment_due_date),
    };
    return body.replace(/\{([a-z_]+)\}/gi, (placeholder, key) => values[key.toLowerCase()] ?? placeholder);
  }, [body, members, selectedMemberId, selectedKey]);

  const openPendingReminder = () => {
    const member = members.find((item) => String(item.id) === String(selectedMemberId));
    if (!member) {
      setError('Select a member before opening the WhatsApp reminder.');
      return;
    }
    if (Number(member.remaining_amount || 0) <= 0) {
      setError('This member has no outstanding payment.');
      return;
    }
    const phone = normalizePhoneNumber(member.mobile_number);
    if (phone.length < 8 || phone.length > 15) {
      setError('Member phone number is not valid for WhatsApp.');
      return;
    }
    const popup = window.open('', '_blank');
    if (!popup) {
      setError('Your browser blocked the WhatsApp window. Allow pop-ups and try again.');
      return;
    }
    popup.opener = null;
    popup.location.href = buildWhatsAppUrl(phone, preview);
    setError('');
    setSuccess(`Payment reminder prepared for ${member.full_name}. Review it in WhatsApp and press Send.`);
  };

  const selectTemplate = (key) => {
    const item = templates.find((template) => template.template_key === key);
    setSelectedKey(key);
    setBody(item?.body || '');
    setSuccess('');
    setError('');
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const updated = templates
        .filter((item) => !item.isLocalFallback)
        .map((item) => item.template_key === selectedKey ? { ...item, body } : item);
      const response = await axios.put('/settings/templates', { templates: updated });
      const savedTemplates = response.data.data || updated;
      setTemplates(savedTemplates.some((item) => item.template_key === 'pending_payment')
        ? savedTemplates
        : [...savedTemplates, pendingPaymentTemplate]);
      setSuccess(response.data.message || 'Message template saved.');
    } catch (saveError) {
      setError(saveError.response?.data?.message || 'Unable to save message template.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Loader />;

  return (
    <Layout>
      <div className="mb-6">
        <h2 className="text-3xl font-semibold text-slate-900 dark:text-slate-100">Admin Settings</h2>
        <p className="mt-2 text-slate-500 dark:text-slate-400">Manage the WhatsApp message templates stored in your database.</p>
      </div>
      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      {success && <Alert type="success" message={success} onClose={() => setSuccess('')} />}

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Message type
            <select value={selectedKey} onChange={(event) => selectTemplate(event.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
              {templates.map((item) => <option key={item.template_key} value={item.template_key}>{item.name}</option>)}
            </select>
          </label>
          {selectedTemplate && (
            <>
              <label className="mt-5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Message
                <textarea value={body} onChange={(event) => setBody(event.target.value)} rows="9" maxLength="4000" className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900" />
              </label>
              <p className="mt-2 text-xs text-slate-500">Placeholders: {'{name}'}, {'{phone}'}, {'{amount}'}, {'{package}'}, {'{joining_date}'}, {'{start_date}'}, {'{end_date}'}, {'{due_date}'}.</p>
              {selectedTemplate.isLocalFallback ? (
                <p className="mt-4 text-sm text-slate-500">This default reminder is available locally because it is not configured in the message templates.</p>
              ) : (
                <button type="button" onClick={handleSave} disabled={saving || !body.trim()} className="mt-5 rounded-2xl bg-sky-600 px-5 py-3 font-semibold text-white hover:bg-sky-700 disabled:opacity-50">
                  {saving ? 'Saving…' : 'Save template'}
                </button>
              )}
            </>
          )}
          {!templates.length && <p className="mt-4 text-sm text-slate-500">No templates exist yet. Run the workflow database migration.</p>}
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950">
          <h3 className="text-xl font-semibold text-slate-900 dark:text-white">Preview</h3>
          <label className="mt-4 block text-sm font-medium text-slate-700 dark:text-slate-300">
            Preview using a member record
            <select value={selectedMemberId} onChange={(event) => setSelectedMemberId(event.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
              <option value="">Show placeholders as written</option>
              {members.map((member) => <option key={member.id} value={member.id}>{member.full_name} · {member.mobile_number}</option>)}
            </select>
          </label>
          <div className="mt-4 min-h-48 whitespace-pre-wrap rounded-2xl bg-slate-50 p-5 text-sm text-slate-800 dark:bg-slate-900 dark:text-slate-100">{preview || 'Enter a message template to preview it.'}</div>
          {selectedKey === 'pending_payment' && (
            <button
              type="button"
              onClick={openPendingReminder}
              disabled={!selectedMemberId || Number(members.find((item) => String(item.id) === String(selectedMemberId))?.remaining_amount || 0) <= 0}
              className="mt-4 inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <FaWhatsapp /> Open Payment Reminder in WhatsApp
            </button>
          )}
          <p className="mt-3 text-xs text-slate-500">Messages open in WhatsApp for review. The app does not claim delivery; press Send in WhatsApp to deliver.</p>
        </section>
      </div>

      <section className="mt-6 rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <h3 className="text-lg font-semibold">Application configuration</h3>
        <p className="mt-2 text-sm text-slate-500">Database and API connection settings are maintained in the backend environment file. Configure WhatsApp Cloud API credentials only if your business needs API-based delivery.</p>
      </section>
    </Layout>
  );
};

export default Settings;
