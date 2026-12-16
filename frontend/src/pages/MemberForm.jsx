import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FaCamera, FaImage } from 'react-icons/fa';
import axios, { BACKEND_ASSET_URL } from '../api/axiosConfig';
import Layout from '../components/layout/Layout';
import Loader from '../components/ui/Loader';
import Alert from '../components/ui/Alert';
import ImageCropper from '../components/ui/ImageCropper';
import { prepareWhatsAppMessage } from '../utils/whatsapp';
import { createRequestKey } from '../utils/requestKey';

const dateInputValue = (value) => {
  const date = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ? '' : date;
};
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const addDays = (date, days) => {
  if (!date || !Number.isFinite(Number(days)) || Number(days) < 1) return '';
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + Number(days) - 1);
  return value.toISOString().slice(0, 10);
};
const daysBetween = (start, end) => {
  if (!start || !end) return '';
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
  return days >= 1 ? days : '';
};

const initialState = {
  full_name: '',
  mobile_number: '',
  start_date: today(),
  end_date: '',
  payment_due_date: '',
  due_amount: 0,
  package_id: '',
  package_name: '',
  duration_days: 30,
  membership_amount: 0,
  cash_payment: 0,
  online_payment: 0,
  payment_date: today(),
  photo: null,
};

const MemberForm = ({ mode }) => {
  const navigate = useNavigate();
  const { id } = useParams();
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const photoUrlRef = useRef(null);
  const creationKeyRef = useRef(createRequestKey());
  const [form, setForm] = useState(initialState);
  const [packages, setPackages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [createdMember, setCreatedMember] = useState(null);
  const [whatsappRetryMember, setWhatsappRetryMember] = useState(null);
  const [whatsappOpening, setWhatsappOpening] = useState(false);
  const [photoPreview, setPhotoPreview] = useState('');
  const [existingPhoto, setExistingPhoto] = useState('');
  const [cropSource, setCropSource] = useState('');

  useEffect(() => () => {
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [packagesRes, memberRes] = await Promise.all([
          axios.get('/packages'),
          mode === 'edit' ? axios.get(`/members/${id}`) : Promise.resolve(null),
        ]);
        setPackages(packagesRes.data.data || []);
        if (mode === 'edit' && memberRes?.data?.data) {
          const member = memberRes.data.data;
          setExistingPhoto(member.photo || '');
          setForm({
            ...initialState,
            ...member,
            package_id: member.package_id || (member.package_name ? 'manual' : ''),
            joining_date: dateInputValue(member.joining_date || member.start_date),
            start_date: dateInputValue(member.start_date || member.joining_date),
            end_date: dateInputValue(member.end_date),
            payment_due_date: dateInputValue(member.payment_due_date || member.end_date),
            payment_date: dateInputValue(member.payment_date) || today(),
            due_amount: member.remaining_amount ?? 0,
            photo: null,
          });
        }
      } catch (loadError) {
        setError(loadError.response?.data?.message || 'Unable to load member form data.');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [id, mode]);

  const setPhotoFile = (file) => {
    if (!file) return;
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    const previewUrl = URL.createObjectURL(file);
    photoUrlRef.current = previewUrl;
    setPhotoPreview(previewUrl);
    setForm((previous) => ({ ...previous, photo: file }));
  };

  const handlePhotoSelect = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file to crop.');
      return;
    }
    const source = URL.createObjectURL(file);
    setCropSource(source);
  };

  const handleCrop = (blob) => {
    const file = new File([blob], 'member-photo.jpg', { type: 'image/jpeg' });
    setPhotoFile(file);
    URL.revokeObjectURL(cropSource);
    setCropSource('');
  };

  const updateDate = (field, value) => {
    setForm((previous) => {
      const next = { ...previous, [field]: value };
      if (field === 'start_date') {
        next.end_date = addDays(next.start_date, next.duration_days);
        if (!previous.payment_due_date || previous.payment_due_date === previous.end_date) {
          next.payment_due_date = next.end_date;
        }
      }
      return next;
    });
  };

  const handlePackageChange = (event) => {
    const packageId = event.target.value;
    const selectedPackage = packages.find((item) => String(item.id) === packageId);
    if (packageId === 'manual') {
      setForm((previous) => {
        const duration = previous.duration_days || 30;
        const endDate = addDays(previous.start_date, duration);
        return {
          ...previous,
          package_id: 'manual',
          package_name: '',
          duration_days: duration,
          membership_amount: 0,
          end_date: endDate,
          payment_due_date: endDate,
          due_amount: 0,
        };
      });
      return;
    }
    setForm((previous) => ({
      ...previous,
      package_id: packageId,
      package_name: selectedPackage?.name || '',
      duration_days: selectedPackage?.duration_days || previous.duration_days,
      membership_amount: selectedPackage ? selectedPackage.price : previous.membership_amount,
      end_date: selectedPackage ? addDays(previous.start_date, selectedPackage.duration_days) : previous.end_date,
      payment_due_date: selectedPackage ? addDays(previous.start_date, selectedPackage.duration_days) : previous.payment_due_date,
      due_amount: selectedPackage
        ? Math.max(Number(selectedPackage.price || 0) - Number(previous.cash_payment || 0) - Number(previous.online_payment || 0), 0)
        : previous.due_amount,
    }));
  };

  const updatePackageDetail = (field, value) => {
    setForm((previous) => {
      const next = { ...previous, [field]: value, package_id: 'manual' };
      if (field === 'membership_amount') {
        const paid = Number(next.cash_payment || 0) + Number(next.online_payment || 0);
        next.due_amount = Math.max(Number(value || 0) - paid, 0);
      }
      return next;
    });
  };

  const updatePaymentAmount = (field, value) => {
    setForm((previous) => {
      const next = { ...previous, [field]: value };
      const paid = Number(next.cash_payment || 0) + Number(next.online_payment || 0);
      next.due_amount = Math.max(Number(next.membership_amount || 0) - paid, 0);
      return next;
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const joiningDate = dateInputValue(form.joining_date || form.start_date);
    if (!joiningDate) {
      setError('Joining date must be a valid date (YYYY-MM-DD).');
      return;
    }
    setSaving(true);
    setError('');
    let messageWindow = null;
    if (mode === 'create') {
      messageWindow = window.open('about:blank', '_blank');
    }

    try {
      const payload = new FormData();
      Object.entries(form).forEach(([key, value]) => {
        if (key === 'joining_date' || value === null || value === undefined) return;
        const normalizedValue = ['start_date', 'end_date', 'payment_due_date', 'payment_date'].includes(key)
          ? dateInputValue(value)
          : value;
        payload.append(key, normalizedValue);
      });
      payload.set('joining_date', joiningDate);

      let member;
      if (mode === 'create') {
        const response = await axios.post('/members', payload, {
          headers: { 'Content-Type': 'multipart/form-data', 'Idempotency-Key': creationKeyRef.current },
        });
        member = response.data.data;
        setCreatedMember(member);
        if (response.data.duplicate) {
          if (messageWindow && !messageWindow.closed) messageWindow.close();
          setWhatsappRetryMember(null);
          setSuccessMessage('This member was already saved for this request. WhatsApp was not opened again.');
        } else {
          try {
            await prepareWhatsAppMessage(member.id, 'welcome', {}, messageWindow);
            setWhatsappRetryMember(null);
            setSuccessMessage('Member saved. WhatsApp opened with the welcome message; review it and press Send there.');
          } catch (messageError) {
            setWhatsappRetryMember(member);
            setSuccessMessage('Member saved, but WhatsApp could not be prepared. Use the button below to retry.');
            setError(messageError.response?.data?.message || messageError.message);
          }
        }
      } else {
        const response = await axios.post(`/members/${id}`, payload, {
          headers: { 'Content-Type': 'multipart/form-data', 'X-HTTP-Method-Override': 'PUT' },
        });
        member = response.data.data;
        setSuccessMessage(response.data.message || 'Member updated successfully.');
        setTimeout(() => navigate('/members'), 900);
      }
    } catch (saveError) {
      if (messageWindow && !messageWindow.closed) messageWindow.close();
      setError(saveError.response?.data?.message || 'Unable to save member.');
    } finally {
      setSaving(false);
    }
  };

  const retryWelcomeWhatsApp = async () => {
    if (!whatsappRetryMember) return;
    setWhatsappOpening(true);
    setError('');
    const popup = window.open('', '_blank');
    try {
      await prepareWhatsAppMessage(whatsappRetryMember.id, 'welcome', {}, popup);
      setSuccessMessage('WhatsApp opened with the welcome message. Review it and press Send there.');
      setWhatsappRetryMember(null);
    } catch (messageError) {
      setError(messageError.response?.data?.message || messageError.message || 'Unable to prepare the welcome message.');
    } finally {
      setWhatsappOpening(false);
    }
  };

  if (loading) return <Loader />;

  if (createdMember && mode === 'create') {
    return (
      <Layout>
        <div className="mx-auto mt-20 max-w-lg rounded-3xl border border-slate-200 bg-white p-8 shadow-soft dark:border-slate-800 dark:bg-slate-950">
          <Alert type={error ? 'error' : 'success'} message={error || successMessage} onClose={() => { setError(''); setSuccessMessage(''); }} />
          <div className="mt-4 text-center">
            <div className="mb-4 text-5xl text-emerald-600">✓</div>
            <h2 className="text-3xl font-semibold text-slate-950 dark:text-slate-100">Member Created</h2>
            <p className="mt-2 text-slate-500 dark:text-slate-400">
              {successMessage || 'The member was saved.'}
            </p>
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">WhatsApp opens a prepared message; it is not delivered until you press Send in WhatsApp.</p>
          </div>
          {whatsappRetryMember && <button type="button" onClick={retryWelcomeWhatsApp} disabled={whatsappOpening} className="mt-6 w-full rounded-2xl bg-emerald-600 px-5 py-3 font-semibold text-white disabled:opacity-50">
            {whatsappOpening ? 'Preparing WhatsApp…' : 'Open WhatsApp welcome message'}
          </button>}
          <button onClick={() => navigate('/members')} className="mt-6 w-full rounded-2xl bg-sky-600 px-5 py-3 font-semibold text-white hover:bg-sky-700">
            Back to members
          </button>
        </div>
      </Layout>
    );
  }

  const photoUrl = photoPreview || (existingPhoto
    ? `${BACKEND_ASSET_URL.replace(/\/+$/, '')}/${String(existingPhoto).replace(/^\/+/, '')}`
    : '');
  const paid = Number(form.cash_payment || 0) + Number(form.online_payment || 0);
  const due = Number(form.due_amount || 0);

  return (
    <Layout>
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950 md:p-8">
        <div className="mb-6 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-3xl font-semibold text-slate-950 dark:text-slate-100">{mode === 'create' ? 'Add New Member' : 'Edit Member'}</h2>
            <p className="mt-2 text-slate-500 dark:text-slate-400">Member details, membership dates, payment status, and cropped photo.</p>
          </div>
          <button type="button" onClick={() => navigate('/members')} className="rounded-full border border-slate-200 px-5 py-3 text-slate-700 dark:border-slate-800 dark:text-slate-200">Back</button>
        </div>

        {successMessage && <Alert type="success" message={successMessage} onClose={() => setSuccessMessage('')} />}
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}

        <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Full name*
            <input name="full_name" value={form.full_name || ''} onChange={(event) => setForm((previous) => ({ ...previous, full_name: event.target.value }))} required className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Phone number*
            <input name="mobile_number" type="tel" value={form.mobile_number || ''} onChange={(event) => setForm((previous) => ({ ...previous, mobile_number: event.target.value }))} required className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Membership Start Date*
            <input name="start_date" type="date" value={form.start_date || ''} onChange={(event) => updateDate('start_date', event.target.value)} required className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Membership End Date*
            <input name="end_date" type="date" value={form.end_date || ''} onChange={(event) => setForm((previous) => ({ ...previous, end_date: event.target.value }))} required className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Due Amount (₹)
            <input name="due_amount" type="number" min="0" step="0.01" value={form.due_amount ?? 0} onChange={(event) => setForm((previous) => ({ ...previous, due_amount: event.target.value }))} className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Due Date
            <input name="payment_due_date" type="date" value={form.payment_due_date || ''} onChange={(event) => setForm((previous) => ({ ...previous, payment_due_date: event.target.value }))} className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Package*
            <select name="package_id" value={form.package_id || ''} onChange={handlePackageChange} required className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
              <option value="manual">Manual / Custom Package</option>
              {packages.map((item) => <option key={item.id} value={item.id}>{item.name} · ₹{item.price}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Package name*
            <input name="package_name" value={form.package_name || ''} onChange={(event) => updatePackageDetail('package_name', event.target.value)} required className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Membership amount (₹)
            <input name="membership_amount" type="number" min="0" step="0.01" value={form.membership_amount ?? 0} onChange={(event) => updatePackageDetail('membership_amount', event.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Payment received date
            <input name="payment_date" type="date" value={form.payment_date || today()} onChange={(event) => setForm((previous) => ({ ...previous, payment_date: event.target.value }))} className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Cash paid (₹)
            <input name="cash_payment" type="number" min="0" step="0.01" value={form.cash_payment ?? 0} onChange={(event) => updatePaymentAmount('cash_payment', event.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Online paid (₹)
            <input name="online_payment" type="number" min="0" step="0.01" value={form.online_payment ?? 0} onChange={(event) => updatePaymentAmount('online_payment', event.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <div className="rounded-2xl bg-slate-50 p-4 text-sm dark:bg-slate-900">
            <div className="flex justify-between"><span>Total paid</span><strong>₹{paid.toFixed(2)}</strong></div>
            <div className="mt-2 flex justify-between text-red-600"><span>Outstanding</span><strong>₹{due.toFixed(2)}</strong></div>
            <div className="mt-2 flex justify-between"><span>Validity</span><strong>{form.start_date && form.end_date ? `${Math.max(Math.round((new Date(`${form.end_date}T00:00:00Z`) - new Date(`${form.start_date}T00:00:00Z`)) / 86400000) + 1, 0)} days` : '—'}</strong></div>
          </div>
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="font-medium text-slate-900 dark:text-white">Member photo</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">Upload or capture an image, adjust the crop and zoom, then save.</p>
              </div>
              <div className="flex gap-2">
                <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoSelect} className="hidden" />
                <input ref={cameraInputRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={handlePhotoSelect} className="hidden" />
                <button type="button" onClick={() => fileInputRef.current?.click()} className="rounded-xl border border-slate-300 px-4 py-2 text-sm dark:border-slate-700"><FaImage className="mr-2 inline" />Choose photo</button>
                <button type="button" onClick={() => cameraInputRef.current?.click()} className="rounded-xl border border-slate-300 px-4 py-2 text-sm dark:border-slate-700"><FaCamera /></button>
              </div>
            </div>
            {photoUrl && <img src={photoUrl} alt="Member crop preview" className="mt-4 h-40 w-40 rounded-2xl object-cover" />}
          </div>
          <div className="lg:col-span-2">
            <button type="submit" disabled={saving} className="w-full rounded-3xl bg-sky-600 px-6 py-3 font-semibold text-white hover:bg-sky-700 disabled:opacity-50">
              {saving ? 'Saving…' : mode === 'create' ? 'Save member' : 'Save member changes'}
            </button>
          </div>
        </form>
      </div>
      {cropSource && <ImageCropper imageUrl={cropSource} onCancel={() => { URL.revokeObjectURL(cropSource); setCropSource(''); }} onCrop={handleCrop} />}
    </Layout>
  );
};

export default MemberForm;
