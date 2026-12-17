<?php
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../helpers/response.php';
require_once __DIR__ . '/../helpers/authMiddleware.php';

requireAuth();
$method = $_SERVER['REQUEST_METHOD'];
$id = $segments[1] ?? null;

if ($method === 'PUT' && $id === 'due-date') {
    $data = $_POST ?: json_decode(file_get_contents('php://input'), true);
    $memberId = $data['member_id'] ?? null;
    $dueDate = $data['due_date'] ?? '';
    $parsedDate = DateTime::createFromFormat('!Y-m-d', (string)$dueDate);
    if (!ctype_digit((string)$memberId) || !$parsedDate || $parsedDate->format('Y-m-d') !== (string)$dueDate) {
        responseJson(['success' => false, 'message' => 'Provide a member and a valid due date (YYYY-MM-DD).'], 422);
    }
    $stmt = $pdo->prepare('UPDATE members SET payment_due_date = :due_date WHERE id = :member_id AND deleted_at IS NULL');
    $stmt->execute(['due_date' => $parsedDate->format('Y-m-d'), 'member_id' => $memberId]);
    if (!$stmt->rowCount()) {
        $stmt = $pdo->prepare('SELECT id FROM members WHERE id = :member_id AND deleted_at IS NULL');
        $stmt->execute(['member_id' => $memberId]);
        if (!$stmt->fetchColumn()) responseJson(['success' => false, 'message' => 'Member not found.'], 404);
    }
    responseJson(['success' => true, 'message' => 'Next payment due date updated.']);
}

if ($method === 'GET') {
    if ($id === 'pending') {
        $sql = 'SELECT m.id AS member_id, m.full_name, m.mobile_number,
                       COALESCE(m.package_name_snapshot, p.name) AS package_name,
                       m.membership_amount, (m.cash_payment + m.online_payment) AS paid_amount,
                       COALESCE(m.remaining_amount, GREATEST(m.membership_amount - m.cash_payment - m.online_payment, 0)) AS remaining_amount,
                       m.payment_due_date, m.start_date, m.end_date,
                       CASE WHEN COALESCE(m.remaining_amount, GREATEST(m.membership_amount - m.cash_payment - m.online_payment, 0)) <= 0 THEN "paid"
                            WHEN m.cash_payment + m.online_payment > 0 THEN "partially_paid"
                            ELSE "unpaid" END AS payment_status
                FROM members m LEFT JOIN packages p ON p.id = m.package_id
                WHERE m.deleted_at IS NULL AND COALESCE(m.remaining_amount, GREATEST(m.membership_amount - m.cash_payment - m.online_payment, 0)) > 0';
        $params = [];
        if (!empty($_GET['from'])) {
            $dateFrom = DateTime::createFromFormat('!Y-m-d', (string)$_GET['from']);
            if (!$dateFrom || $dateFrom->format('Y-m-d') !== (string)$_GET['from']) {
                responseJson(['success' => false, 'message' => 'Start date must be a valid date (YYYY-MM-DD).'], 422);
            }
            $sql .= ' AND m.payment_due_date >= :date_from';
            $params['date_from'] = $dateFrom->format('Y-m-d');
        }
        if (!empty($_GET['to'])) {
            $dateTo = DateTime::createFromFormat('!Y-m-d', (string)$_GET['to']);
            if (!$dateTo || $dateTo->format('Y-m-d') !== (string)$_GET['to']) {
                responseJson(['success' => false, 'message' => 'End date must be a valid date (YYYY-MM-DD).'], 422);
            }
            if (isset($dateFrom) && $dateFrom > $dateTo) {
                responseJson(['success' => false, 'message' => 'Start date cannot be after end date.'], 422);
            }
            $sql .= ' AND m.payment_due_date <= :date_to';
            $params['date_to'] = $dateTo->format('Y-m-d');
        }
        $sql .= ' ORDER BY m.payment_due_date ASC, m.full_name ASC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        responseJson(['success' => true, 'data' => $stmt->fetchAll()]);
    }

    $paymentColumns = array_fill_keys($pdo->query('SHOW COLUMNS FROM payments')->fetchAll(PDO::FETCH_COLUMN, 0), true);
    $memberColumns = array_fill_keys($pdo->query('SHOW COLUMNS FROM members')->fetchAll(PDO::FETCH_COLUMN, 0), true);
    $cycleStartDate = isset($paymentColumns['cycle_start_date']) ? 'pay.cycle_start_date' : 'NULL';
    $balanceAfter = isset($paymentColumns['balance_after']) ? 'pay.balance_after' : 'NULL';
    $transactionDate = isset($paymentColumns['transaction_date']) ? 'pay.transaction_date' : 'NULL';
    $source = isset($paymentColumns['source']) ? 'pay.source' : '"recorded"';
    $renewalId = isset($paymentColumns['renewal_id']) ? 'pay.renewal_id' : 'NULL';
    $paymentPurpose = isset($paymentColumns['payment_purpose']) ? 'pay.payment_purpose' : '"membership"';
    $paymentGroupKey = isset($paymentColumns['payment_group_key']) ? 'pay.payment_group_key' : 'NULL';
    $totalAmount = isset($paymentColumns['total_amount']) ? 'pay.total_amount' : 'NULL';
    $dueDate = isset($paymentColumns['due_date']) ? 'pay.due_date' : 'NULL';
    $membershipAmount = isset($memberColumns['membership_amount'])
        ? 'COALESCE(m.membership_amount, p.price, 0)'
        : '(m.cash_payment + m.online_payment + m.remaining_amount)';
    $memberPackageName = isset($memberColumns['package_name_snapshot'])
        ? 'COALESCE(m.package_name_snapshot, p.name)'
        : 'p.name';

    $sql = 'SELECT pay.id, pay.member_id, pay.amount, pay.type, ' . $cycleStartDate . ' AS cycle_start_date,
                   ' . $balanceAfter . ' AS remaining_amount, ' . $transactionDate . ' AS transaction_date,
                   ' . $source . ' AS source, ' . $renewalId . ' AS renewal_id,
                   ' . $paymentPurpose . ' AS payment_purpose, ' . $paymentGroupKey . ' AS payment_group_key,
                   ' . $totalAmount . ' AS total_amount, ' . $dueDate . ' AS due_date, pay.created_at,
                   m.full_name AS member_name, m.mobile_number AS member_mobile,
                   ' . $memberPackageName . ' AS package_name, ' . $membershipAmount . ' AS membership_amount,
                   m.cash_payment AS cash_received, m.online_payment AS online_received,
                   (m.cash_payment + m.online_payment) AS total_paid,
                   COALESCE(m.remaining_amount, GREATEST(' . $membershipAmount . ' - m.cash_payment - m.online_payment, 0)) AS outstanding_amount,
                   CASE WHEN COALESCE(m.remaining_amount, GREATEST(' . $membershipAmount . ' - m.cash_payment - m.online_payment, 0)) <= 0 THEN "paid"
                        WHEN m.cash_payment + m.online_payment > 0 THEN "partially_paid"
                        ELSE "unpaid" END AS payment_status
            FROM payments pay
            JOIN members m ON m.id = pay.member_id
            LEFT JOIN packages p ON p.id = m.package_id';
    $params = [];
    if ($id && ctype_digit((string)$id)) {
        $sql .= ' WHERE pay.member_id = :member_id';
        $params['member_id'] = $id;
    }
    $sortOrder = isset($paymentColumns['transaction_date'])
        ? 'pay.transaction_date DESC, pay.created_at DESC'
        : 'pay.created_at DESC';
    $sql .= ' ORDER BY ' . $sortOrder . ', pay.id DESC';
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    responseJson(['success' => true, 'data' => $stmt->fetchAll()]);
}

if ($method === 'POST') {
    $data = $_POST ?: json_decode(file_get_contents('php://input'), true);
    $memberId = $data['member_id'] ?? null;
    $cashAmount = $data['cash_amount'] ?? null;
    $onlineAmount = $data['online_amount'] ?? null;
    $isSplitPayload = array_key_exists('cash_amount', $data) || array_key_exists('online_amount', $data);
    if ($isSplitPayload) {
        if (!is_numeric($cashAmount ?? 0) || !is_numeric($onlineAmount ?? 0) ||
            (float)($cashAmount ?? 0) < 0 || (float)($onlineAmount ?? 0) < 0) {
            responseJson(['success' => false, 'message' => 'Cash and online amounts must be zero or greater.'], 422);
        }
        $cashAmount = round((float)($cashAmount ?? 0), 2);
        $onlineAmount = round((float)($onlineAmount ?? 0), 2);
        $amount = round($cashAmount + $onlineAmount, 2);
    } else {
        $amount = $data['amount'] ?? null;
        $type = $data['type'] ?? 'cash';
        if (!is_numeric($amount) || (float)$amount <= 0 || !in_array($type, ['cash', 'online'], true)) {
            responseJson(['success' => false, 'message' => 'Provide a member, a positive payment amount, and cash or online payment type.'], 422);
        }
        $amount = round((float)$amount, 2);
        $cashAmount = $type === 'cash' ? $amount : 0;
        $onlineAmount = $type === 'online' ? $amount : 0;
    }
    $purpose = $data['payment_purpose'] ?? 'membership';
    $idempotencyKey = $_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? ($data['idempotency_key'] ?? null);
    if (!ctype_digit((string)$memberId) || $amount <= 0 ||
        !in_array($purpose, ['joining_fee', 'membership', 'renewal', 'other'], true)) {
        responseJson(['success' => false, 'message' => 'Provide a member, a positive payment, and a valid payment purpose.'], 422);
    }
    if (!$idempotencyKey || strlen((string)$idempotencyKey) < 8 || strlen((string)$idempotencyKey) > 100) {
        responseJson(['success' => false, 'message' => 'A unique payment request key is required.'], 422);
    }
    $transactionDate = $data['transaction_date'] ?? date('Y-m-d');
    $parsedDate = DateTime::createFromFormat('!Y-m-d', (string)$transactionDate);
    if (!$parsedDate || $parsedDate->format('Y-m-d') !== (string)$transactionDate) {
        responseJson(['success' => false, 'message' => 'Payment date must be a valid date (YYYY-MM-DD).'], 422);
    }
    $paymentDueDate = null;
    if (!empty($data['due_date'])) {
        $parsedDueDate = DateTime::createFromFormat('!Y-m-d', (string)$data['due_date']);
        if (!$parsedDueDate || $parsedDueDate->format('Y-m-d') !== (string)$data['due_date']) {
            responseJson(['success' => false, 'message' => 'Due date must be a valid date (YYYY-MM-DD).'], 422);
        }
        $paymentDueDate = $parsedDueDate->format('Y-m-d');
    }
    $paymentGroupKey = hash('sha256', (string)$idempotencyKey);

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare('SELECT id, member_id FROM payments WHERE payment_group_key = :group_key ORDER BY id ASC LIMIT 1');
        $stmt->execute(['group_key' => $paymentGroupKey]);
        $existingPayment = $stmt->fetch();
        if ($existingPayment) {
            if ((int)$existingPayment['member_id'] !== (int)$memberId) {
                $pdo->rollBack();
                responseJson(['success' => false, 'message' => 'This payment request key has already been used for another member.'], 409);
            }
            $pdo->commit();
            responseJson(['success' => true, 'duplicate' => true, 'message' => 'This payment was already recorded.', 'data' => ['id' => $existingPayment['id'], 'payment_group_key' => $paymentGroupKey]]);
        }

        $stmt = $pdo->prepare('SELECT id, start_date, joining_date, membership_amount, cash_payment, online_payment, payment_due_date, deleted_at
                               FROM members WHERE id = :id FOR UPDATE');
        $stmt->execute(['id' => $memberId]);
        $member = $stmt->fetch();
        if (!$member || $member['deleted_at'] !== null) {
            $pdo->rollBack();
            responseJson(['success' => false, 'message' => 'Member not found.'], 404);
        }
        $stmt = $pdo->prepare('SELECT id, member_id FROM payments WHERE payment_group_key = :group_key FOR UPDATE');
        $stmt->execute(['group_key' => $paymentGroupKey]);
        $existingPayment = $stmt->fetch();
        if ($existingPayment) {
            if ((int)$existingPayment['member_id'] !== (int)$memberId) {
                $pdo->rollBack();
                responseJson(['success' => false, 'message' => 'This payment request key has already been used for another member.'], 409);
            }
            $pdo->commit();
            responseJson(['success' => true, 'duplicate' => true, 'message' => 'This payment was already recorded.', 'data' => ['id' => $existingPayment['id'], 'payment_group_key' => $paymentGroupKey]]);
        }
        $paid = (float)$member['cash_payment'] + (float)$member['online_payment'];
        $balance = max(round((float)$member['membership_amount'] - $paid, 2), 0);
        if ($amount > $balance) {
            $pdo->rollBack();
            responseJson(['success' => false, 'message' => 'Payment is greater than the outstanding balance.'], 422);
        }

        $balanceAfter = round($balance - $amount, 2);
        $cycleStart = $member['start_date'] ?: $member['joining_date'];
        $stmt = $pdo->prepare('INSERT INTO payments
                               (member_id, amount, type, cycle_start_date, balance_after, transaction_date,
                                source, idempotency_key, payment_purpose, payment_group_key, total_amount, due_date)
                               VALUES (:member_id, :amount, :type, :cycle_start_date, :balance_after,
                                       :transaction_date, "recorded", :idempotency_key, :payment_purpose,
                                       :payment_group_key, :total_amount, :due_date)');
        $insertPayment = function ($type, $partAmount) use ($stmt, $pdo, $memberId, $cycleStart, $balanceAfter, $parsedDate, $idempotencyKey, $purpose, $paymentGroupKey, $member, $paymentDueDate) {
            if ($partAmount <= 0) return null;
            $stmt->execute([
                'member_id' => $memberId,
                'amount' => $partAmount,
                'type' => $type,
                'cycle_start_date' => $cycleStart,
                'balance_after' => $balanceAfter,
                'transaction_date' => $parsedDate->format('Y-m-d'),
                'idempotency_key' => hash('sha256', (string)$idempotencyKey . ':' . $type),
                'payment_purpose' => $purpose,
                'payment_group_key' => $paymentGroupKey,
                'total_amount' => $member['membership_amount'],
                'due_date' => $paymentDueDate ?: $member['payment_due_date'],
            ]);
            return (int)$pdo->lastInsertId();
        };
        $paymentIds = array_values(array_filter([
            $insertPayment('cash', $cashAmount),
            $insertPayment('online', $onlineAmount),
        ]));
        $stmt = $pdo->prepare('UPDATE members SET cash_payment = cash_payment + :cash_amount,
                online_payment = online_payment + :online_amount, remaining_amount = :balance,
                payment_due_date = :payment_due_date, whatsapp_status = "pending",
                whatsapp_sent_at = NULL WHERE id = :id');
        $stmt->execute([
            'cash_amount' => $cashAmount,
            'online_amount' => $onlineAmount,
            'balance' => $balanceAfter,
            'payment_due_date' => $paymentDueDate ?: $member['payment_due_date'],
            'id' => $memberId,
        ]);
        $stmt = $pdo->prepare('UPDATE renewals SET whatsapp_status = "pending", whatsapp_sent_at = NULL
            WHERE member_id = :member_id ORDER BY id DESC LIMIT 1');
        $stmt->execute(['member_id' => $memberId]);
        $pdo->commit();
        responseJson(['success' => true, 'message' => 'Payment recorded successfully.', 'data' => [
            'ids' => $paymentIds,
            'payment_group_key' => $paymentGroupKey,
            'amount_received' => $amount,
            'balance_after' => $balanceAfter,
        ]], 201);
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        if ($exception instanceof PDOException && $exception->getCode() === '23000') {
            $stmt = $pdo->prepare('SELECT id, member_id FROM payments WHERE payment_group_key = :group_key ORDER BY id ASC LIMIT 1');
            $stmt->execute(['group_key' => $paymentGroupKey]);
            $existingPayment = $stmt->fetch();
            if ($existingPayment) {
                if ((int)$existingPayment['member_id'] !== (int)$memberId) {
                    responseJson(['success' => false, 'message' => 'This payment request key has already been used for another member.'], 409);
                }
                logServerThrowable($exception, 'Duplicate payment request reconciled');
                responseJson(['success' => true, 'duplicate' => true, 'message' => 'This payment was already recorded.', 'data' => ['id' => $existingPayment['id'], 'payment_group_key' => $paymentGroupKey]]);
            }
        }
        throw $exception;
    }
}

responseJson(['success' => false, 'message' => 'Method not allowed'], 405);
