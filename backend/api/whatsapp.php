<?php
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../helpers/response.php';
require_once __DIR__ . '/../helpers/authMiddleware.php';
require_once __DIR__ . '/../helpers/whatsapp.php';

requireAuth();
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    responseJson(['success' => false, 'message' => 'Method not allowed.'], 405);
}

$data = $_POST ?: json_decode(file_get_contents('php://input'), true);
$type = $data['message_type'] ?? null;
$legacyActions = [
    'send_join_message' => 'welcome',
    'send_expiry_alert' => 'pending_payment',
    'send_renewal_reminder' => 'renewal',
    'send_payment_receipt' => 'payment_received',
];
if (!$type && isset($data['action'])) $type = $legacyActions[$data['action']] ?? null;
if (!in_array($type, ['welcome', 'renewal', 'pending_payment', 'payment_received'], true)) {
    responseJson(['success' => false, 'message' => 'Select a supported message type.'], 422);
}

$memberId = $data['member_id'] ?? null;
if (!ctype_digit((string)$memberId)) responseJson(['success' => false, 'message' => 'Member id is required.'], 422);

$stmt = $pdo->prepare('SELECT m.*, COALESCE(m.start_date, m.joining_date) AS current_start_date,
                              COALESCE(m.membership_amount, p.price, 0) AS current_membership_amount,
                              COALESCE(m.package_name_snapshot, p.name) AS package_name,
                              COALESCE(m.remaining_amount, GREATEST(COALESCE(m.membership_amount, p.price, 0) - m.cash_payment - m.online_payment, 0)) AS current_due
                       FROM members m LEFT JOIN packages p ON p.id = m.package_id
                       WHERE m.id = :id AND m.deleted_at IS NULL');
$stmt->execute(['id' => $memberId]);
$member = $stmt->fetch();
if (!$member) responseJson(['success' => false, 'message' => 'Member not found.'], 404);

$amount = (float)$member['current_membership_amount'];
if ($type === 'pending_payment') {
    $amount = (float)$member['current_due'];
    if ($amount <= 0) responseJson(['success' => false, 'message' => 'This member has no outstanding payment.'], 422);
}
if ($type === 'payment_received') {
    $paymentId = $data['payment_id'] ?? null;
    if ($paymentId && ctype_digit((string)$paymentId)) {
        $stmt = $pdo->prepare('SELECT amount, source, transaction_date, payment_group_key
                               FROM payments WHERE id = :id AND member_id = :member_id');
        $stmt->execute(['id' => $paymentId, 'member_id' => $memberId]);
        $payment = $stmt->fetch();
        if (!$payment) responseJson(['success' => false, 'message' => 'Payment record not found.'], 404);
        if (in_array($payment['source'], ['legacy_balance', 'member_adjustment'], true) || !$payment['transaction_date']) {
            responseJson(['success' => false, 'message' => 'A receipt can only be prepared for a dated payment transaction.'], 422);
        }
        if ($payment['payment_group_key']) {
            $stmt = $pdo->prepare('SELECT SUM(amount) FROM payments
                                   WHERE member_id = :member_id AND payment_group_key = :payment_group_key');
            $stmt->execute(['member_id' => $memberId, 'payment_group_key' => $payment['payment_group_key']]);
            $amount = (float)$stmt->fetchColumn();
        } else {
            $amount = (float)$payment['amount'];
        }
        if ($amount <= 0) responseJson(['success' => false, 'message' => 'A receipt can only be prepared for a positive payment.'], 422);
    } else {
        responseJson(['success' => false, 'message' => 'A valid payment record is required for a receipt.'], 422);
    }
}

$stmt = $pdo->prepare('SELECT body FROM message_templates WHERE template_key = :template_key');
$stmt->execute(['template_key' => $type]);
$template = $stmt->fetchColumn();
if ($template === false) responseJson(['success' => false, 'message' => 'Message template is not configured. Run the database migration and save a template in Settings.'], 500);

$values = [
    'name' => $member['full_name'],
    'phone' => $member['mobile_number'],
    'amount' => number_format($amount, 2, '.', ''),
    'package' => $member['package_name'] ?: 'Membership',
    'joining_date' => $member['joining_date'],
    'start_date' => $member['current_start_date'],
    'end_date' => $member['end_date'],
    'due_date' => $member['payment_due_date'] ?: $member['end_date'],
];
$message = renderMessageTemplate($template, $values);
$phone = normalizeWhatsAppNumber($member['mobile_number']);
if (!$phone) responseJson(['success' => false, 'message' => 'Member phone number is not valid for WhatsApp.'], 422);

responseJson([
    'success' => true,
    'delivery_mode' => 'click_to_chat',
    'status' => 'prepared',
    'message' => 'WhatsApp message prepared. Open it in WhatsApp, review it, and press Send; no message has been sent yet.',
    'data' => [
        'phone' => $phone,
        'text' => $message,
        'url' => 'https://wa.me/' . $phone . '?text=' . rawurlencode($message),
    ],
]);
