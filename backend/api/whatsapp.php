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
if (!is_array($data)) $data = [];
if (($data['action'] ?? null) === 'mark_sent') {
    $entityType = $data['entity_type'] ?? '';
    $entityId = $data['id'] ?? null;
    if (!in_array($entityType, ['member', 'renewal'], true) || !ctype_digit((string)$entityId) || (int)$entityId < 1) {
        responseJson(['success' => false, 'message' => 'A valid member or renewal is required.'], 400);
    }

    $table = $entityType === 'member' ? 'members' : 'renewals';
    $where = $entityType === 'member' ? 'id = :id AND deleted_at IS NULL' : 'id = :id';
    $stmt = $pdo->prepare('SELECT id FROM ' . $table . ' WHERE ' . $where);
    $stmt->execute(['id' => $entityId]);
    if (!$stmt->fetchColumn()) {
        responseJson(['success' => false, 'message' => ucfirst($entityType) . ' not found.'], 404);
    }

    $stmt = $pdo->prepare('UPDATE ' . $table . '
        SET whatsapp_status = "sent", whatsapp_sent_at = CURRENT_TIMESTAMP
        WHERE id = :id');
    $stmt->execute(['id' => $entityId]);
    $stmt = $pdo->prepare('SELECT whatsapp_status, whatsapp_sent_at FROM ' . $table . ' WHERE id = :id');
    $stmt->execute(['id' => $entityId]);
    responseJson(['success' => true, 'message' => 'WhatsApp message marked as sent.', 'data' => $stmt->fetch()]);
}

$type = $data['message_type'] ?? null;
$legacyActions = [
    'send_join_message' => 'welcome',
    'send_expiry_alert' => 'renewal',
    'send_renewal_reminder' => 'pending_payment',
    'send_payment_receipt' => 'payment_received',
];
if (!$type && isset($data['action'])) $type = $legacyActions[$data['action']] ?? null;
if (!in_array($type, ['welcome', 'renewal', 'renewal_confirmation', 'pending_payment', 'payment_received'], true)) {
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
$renewalDate = null;
if ($type === 'pending_payment') {
    $amount = (float)$member['current_due'];
    if ($amount <= 0) responseJson(['success' => false, 'message' => 'This member has no outstanding payment.'], 422);
}
if ($type === 'renewal_confirmation') {
    $renewalId = $data['renewal_id'] ?? null;
    if (!ctype_digit((string)$renewalId) || (int)$renewalId < 1) {
        responseJson(['success' => false, 'message' => 'A valid renewal record is required for a renewal confirmation.'], 422);
    }
    $stmt = $pdo->prepare('SELECT r.amount, r.start_date, r.new_end_date, r.renewal_date,
                                  COALESCE((SELECT MIN(p.transaction_date) FROM payments p
                                            WHERE p.renewal_id = r.id AND p.transaction_date IS NOT NULL),
                                           DATE(r.renewal_date)) AS transaction_date,
                                  COALESCE(r.package_name_snapshot, p.name) AS package_name
                           FROM renewals r
                           LEFT JOIN packages p ON p.id = r.package_id
                           WHERE r.id = :renewal_id AND r.member_id = :member_id');
    $stmt->execute(['renewal_id' => $renewalId, 'member_id' => $memberId]);
    $renewal = $stmt->fetch();
    if (!$renewal) responseJson(['success' => false, 'message' => 'Renewal record not found.'], 404);
    $amount = (float)$renewal['amount'];
    $renewalDate = $renewal['transaction_date'];
    $member['current_start_date'] = $renewal['start_date'] ?: $member['current_start_date'];
    $member['end_date'] = $renewal['new_end_date'];
    $member['payment_due_date'] = $renewal['new_end_date'];
    $member['package_name'] = $renewal['package_name'] ?: $member['package_name'];
}
if ($type === 'payment_received') {
    $paymentId = $data['payment_id'] ?? null;
    $renewalId = $data['renewal_id'] ?? null;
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
    } elseif ($renewalId && ctype_digit((string)$renewalId)) {
        $stmt = $pdo->prepare('SELECT r.amount, r.start_date, r.new_end_date, r.renewal_date,
                                      COALESCE((SELECT MIN(p.transaction_date) FROM payments p
                                                WHERE p.renewal_id = r.id AND p.transaction_date IS NOT NULL),
                                               DATE(r.renewal_date)) AS transaction_date,
                                      COALESCE(r.package_name_snapshot, p.name) AS package_name
                               FROM renewals r
                               LEFT JOIN packages p ON p.id = r.package_id
                               WHERE r.id = :renewal_id AND r.member_id = :member_id');
        $stmt->execute(['renewal_id' => $renewalId, 'member_id' => $memberId]);
        $renewal = $stmt->fetch();
        if (!$renewal) responseJson(['success' => false, 'message' => 'Renewal record not found.'], 404);
        $amount = (float)$renewal['amount'];
        $renewalDate = $renewal['transaction_date'];
        $member['current_start_date'] = $renewal['start_date'] ?: $member['current_start_date'];
        $member['end_date'] = $renewal['new_end_date'];
        $member['payment_due_date'] = $renewal['new_end_date'];
        $member['package_name'] = $renewal['package_name'] ?: $member['package_name'];
    } else {
        responseJson(['success' => false, 'message' => 'A valid payment or renewal record is required for a receipt.'], 422);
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
    'joining_date' => formatWhatsAppDate($member['joining_date']),
    'start_date' => formatWhatsAppDate($member['current_start_date']),
    'end_date' => formatWhatsAppDate($member['end_date']),
    'renewal_date' => formatWhatsAppDate($renewalDate ?: date('Y-m-d')),
    'due_date' => formatWhatsAppDate($member['payment_due_date'] ?: $member['end_date']),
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
