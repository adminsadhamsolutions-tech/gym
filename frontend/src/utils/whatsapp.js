import axios from '../api/axiosConfig';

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
    if (messageWindow && !messageWindow.closed) messageWindow.close();
    throw error;
  }
}
