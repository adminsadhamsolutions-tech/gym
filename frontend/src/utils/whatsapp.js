import axios from '../api/axiosConfig';
import { buildWhatsAppUrl, normalizePhoneNumber } from './whatsappHelpers';

export const PENDING_PAYMENT_TEMPLATE = 'Hi {name}, ₹{amount} is pending for your {package} membership. Please pay by {due_date}.';

const formatDate = (value) => {
  if (!value) return '—';
  const date = String(value).slice(0, 10);
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleDateString('en-IN');
};

const buildPendingPaymentMessage = (member) => {
  const values = {
    name: member.full_name || '',
    amount: Number(member.remaining_amount || 0).toFixed(2),
    package: member.package_name || 'Membership',
    due_date: formatDate(member.payment_due_date),
  };
  return PENDING_PAYMENT_TEMPLATE.replace(/\{([a-z_]+)\}/gi, (placeholder, key) =>
    values[key.toLowerCase()] ?? placeholder
  );
};

const openPreparedMessage = (message, messageWindow) => {
  const result = {
    phone: normalizePhoneNumber(message.phone),
    text: message.text,
  };
  if (result.phone.length < 8 || result.phone.length > 15) {
    throw new Error('Member phone number is not valid for WhatsApp.');
  }
  result.url = buildWhatsAppUrl(result.phone, result.text);
  if (!messageWindow || messageWindow.closed) messageWindow = window.open('', '_blank');
  if (!messageWindow) throw new Error('Your browser blocked the WhatsApp window. Allow pop-ups and try again.');
  messageWindow.opener = null;
  messageWindow.location.href = result.url;
  return {
    success: true,
    delivery_mode: 'click_to_chat',
    status: 'prepared',
    data: result,
  };
};

export async function prepareWhatsAppMessage(memberId, messageType, options = {}, popup = null) {
  let messageWindow = popup;
  try {
    const response = await axios.post('/whatsapp', {
      message_type: messageType,
      member_id: memberId,
      ...options,
    });
    const result = response.data?.data;
    if (!response.data?.success || !result?.url) {
      throw new Error(response.data?.message || 'Could not prepare the WhatsApp message.');
    }
    if (!messageWindow || messageWindow.closed) messageWindow = window.open('', '_blank');
    if (!messageWindow) throw new Error('Your browser blocked the WhatsApp window. Allow pop-ups and try again.');
    messageWindow.opener = null;
    messageWindow.location.href = result.url;
    return response.data;
  } catch (error) {
    const apiMessage = error.response?.data?.message || '';
    const shouldUsePendingPaymentFallback = messageType === 'pending_payment' && (
      apiMessage.includes('Message template is not configured') ||
      apiMessage.includes('This member has no outstanding payment')
    );
    if (shouldUsePendingPaymentFallback) {
      try {
        const response = await axios.get(`/members/${memberId}`);
        const member = response.data?.data;
        if (!response.data?.success || !member) {
          throw new Error(response.data?.message || 'Unable to load member details for the reminder.');
        }
        return openPreparedMessage({
          phone: member.mobile_number,
          text: buildPendingPaymentMessage(member),
        }, messageWindow);
      } catch (fallbackError) {
        if (messageWindow && !messageWindow.closed) messageWindow.close();
        throw fallbackError;
      }
    }
    if (messageWindow && !messageWindow.closed) messageWindow.close();
    throw error;
  }
}
