<?php
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../helpers/response.php';
require_once __DIR__ . '/../helpers/authMiddleware.php';
require_once __DIR__ . '/../helpers/upload.php';

requireAuth();
$method = $_SERVER['REQUEST_METHOD'];
$validationStatus = $method === 'POST' ? 400 : 422;
if (!empty($_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'])) {
    $method = $_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'];
    $validationStatus = $method === 'POST' ? 400 : 422;
}

function memberDate($value, $field, $status = 422) {
    $date = DateTime::createFromFormat('!Y-m-d', (string)$value);
    if (!$date || $date->format('Y-m-d') !== $value) {
        responseJson(['success' => false, 'message' => "$field must be a valid date (YYYY-MM-DD)."], $status);
    }
    return $date->format('Y-m-d');
}

function memberRows($pdo, $id = null) {
    $columns = array_fill_keys($pdo->query('SHOW COLUMNS FROM members')->fetchAll(PDO::FETCH_COLUMN, 0), true);
    $startDate = isset($columns['start_date'])
        ? 'COALESCE(m.start_date, m.joining_date)'
        : 'm.joining_date';
    $membershipAmount = isset($columns['membership_amount'])
        ? 'COALESCE(m.membership_amount, p.price, 0)'
        : '(m.cash_payment + m.online_payment + m.remaining_amount)';
    $paymentDueDate = isset($columns['payment_due_date'])
        ? 'COALESCE(m.payment_due_date, m.end_date)'
        : 'm.end_date';
    $remainingAmount = isset($columns['remaining_amount'])
        ? 'COALESCE(m.remaining_amount, GREATEST((' . $membershipAmount . ') - m.cash_payment - m.online_payment, 0))'
        : 'GREATEST((' . $membershipAmount . ') - m.cash_payment - m.online_payment, 0)';
    $notArchived = isset($columns['deleted_at']) ? 'm.deleted_at IS NULL' : '1 = 1';

    $sql = 'SELECT m.id, m.full_name, m.mobile_number, m.joining_date,
                   ' . $startDate . ' AS start_date,
                   m.end_date, m.package_id,
                   ' . $membershipAmount . ' AS membership_amount,
                   ' . $paymentDueDate . ' AS payment_due_date, m.cash_payment, m.online_payment,
                   m.whatsapp_added, m.join_message_status, m.renewal_message_status,
                   m.whatsapp_status, m.whatsapp_sent_at,
                   m.photo, m.created_at, m.updated_at,
                   COALESCE(m.package_name_snapshot, p.name) AS package_name,
                   COALESCE(m.duration_days_snapshot, p.duration_days) AS duration_days,
                   (m.cash_payment + m.online_payment) AS paid_amount,
                   ' . $remainingAmount . ' AS remaining_amount,
                   CASE
                     WHEN (' . $remainingAmount . ') <= 0 THEN "paid"
                     WHEN m.cash_payment + m.online_payment > 0 THEN "partially_paid"
                     ELSE "unpaid"
                   END AS payment_status
            FROM members m
            LEFT JOIN packages p ON m.package_id = p.id
            WHERE ' . $notArchived;
    if ($id !== null) {
        $stmt = $pdo->prepare($sql . ' AND m.id = :id');
        $stmt->execute(['id' => $id]);
        return $stmt->fetch();
    }
    return $pdo->query($sql . ' ORDER BY m.id DESC')->fetchAll();
}

function recordMemberPayment($pdo, $memberId, $amount, $type, $cycleStart, $balanceAfter, $key, $purpose, $groupKey, $totalAmount, $dueDate, $transactionDate) {
    if ((float)$amount === 0.0) return;
    $source = (float)$amount < 0 ? 'member_adjustment' : 'recorded';
    $stmt = $pdo->prepare('INSERT INTO payments
                           (member_id, amount, type, cycle_start_date, balance_after, transaction_date,
                            source, idempotency_key, payment_purpose, payment_group_key, total_amount, due_date)
                           VALUES (:member_id, :amount, :type, :cycle_start_date, :balance_after,
                                   :transaction_date, :source, :idempotency_key, :payment_purpose,
                                   :payment_group_key, :total_amount, :due_date)');
    $stmt->execute([
        'member_id' => $memberId,
        'amount' => $amount,
        'type' => $type,
        'cycle_start_date' => $cycleStart,
        'balance_after' => $balanceAfter,
        'transaction_date' => $transactionDate,
        'source' => $source,
        'idempotency_key' => $key,
        'payment_purpose' => $purpose,
        'payment_group_key' => $groupKey,
        'total_amount' => $totalAmount,
        'due_date' => $dueDate,
    ]);
}

if ($method === 'GET') {
    if (isset($id) && ctype_digit((string)$id)) {
        $member = memberRows($pdo, (int)$id);
        if (!$member) responseJson(['success' => false, 'message' => 'Member not found'], 404);
        responseJson(['success' => true, 'data' => $member]);
    }
    responseJson(['success' => true, 'data' => memberRows($pdo)]);
}

if ($method === 'POST' || $method === 'PUT') {
    if ($method === 'PUT' && (!isset($id) || !ctype_digit((string)$id))) {
        responseJson(['success' => false, 'message' => 'Member id is required'], 400);
    }

    $data = $_POST;
    if (!$data) {
        $decoded = json_decode(file_get_contents('php://input'), true);
        $data = is_array($decoded) ? $decoded : [];
    }

    $creationKey = null;
    if ($method === 'POST') {
        $creationKey = $_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? ($data['idempotency_key'] ?? null);
        if (!$creationKey || strlen((string)$creationKey) < 8 || strlen((string)$creationKey) > 100) {
            responseJson(['success' => false, 'message' => 'A unique member request key is required.'], $validationStatus);
        }
    }

    $current = null;
    if ($method === 'PUT') {
        $stmt = $pdo->prepare('SELECT * FROM members WHERE id = :id AND deleted_at IS NULL');
        $stmt->execute(['id' => $id]);
        $current = $stmt->fetch();
        if (!$current) responseJson(['success' => false, 'message' => 'Member not found'], 404);
        $data = array_merge($current, $data);
    }

    $fullName = trim((string)($data['full_name'] ?? ''));
    $mobileNumber = trim((string)($data['mobile_number'] ?? ''));
    if ($fullName === '' || $mobileNumber === '') {
        responseJson(['success' => false, 'message' => 'Member name and phone number are required.'], $validationStatus);
    }

    $startDate = memberDate($data['start_date'] ?? ($data['joining_date'] ?? ''), 'Starting date', $validationStatus);
    $joiningDate = !empty($data['joining_date'])
        ? memberDate($data['joining_date'], 'Joining date', $validationStatus)
        : $startDate;
    $endDate = memberDate($data['end_date'] ?? '', 'Ending date', $validationStatus);
    if ($endDate < $startDate) {
        responseJson(['success' => false, 'message' => 'Ending date cannot be before starting date.'], $validationStatus);
    }
    $dueDate = !empty($data['payment_due_date']) ? memberDate($data['payment_due_date'], 'Payment due date', $validationStatus) : $endDate;

    $packageId = $data['package_id'] ?? null;
    $packageName = trim((string)($data['package_name'] ?? ''));
    $durationDays = $data['duration_days'] ?? null;
    $manualPackage = $packageId === 'manual' || (($packageId === null || $packageId === '') && $packageName !== '');
    if ($manualPackage || $packageId === '') $packageId = null;
    $packageNameSnapshot = $manualPackage ? $packageName : null;
    $durationDaysSnapshot = $manualPackage ? (int)$durationDays : null;
    $package = null;
    if ($packageId !== null) {
        if (!ctype_digit((string)$packageId)) responseJson(['success' => false, 'message' => 'Invalid package.'], $validationStatus);
        try {
            $stmt = $pdo->prepare('SELECT id, name, price, duration_days FROM packages WHERE id = :id');
            $stmt->execute(['id' => $packageId]);
            $package = $stmt->fetch();
        } catch (Throwable $exception) {
            if ($method !== 'POST') throw $exception;
            error_log($exception->__toString());
            responseJson(['success' => false, 'message' => $exception->getMessage()], 500);
        }
        if (!$package) responseJson(['success' => false, 'message' => 'Selected package not found.'], $validationStatus);
    }

    $membershipAmount = $data['membership_amount'] ?? ($package['price'] ?? ($current['membership_amount'] ?? 0));
    if (!is_numeric($membershipAmount) || (float)$membershipAmount < 0) {
        responseJson(['success' => false, 'message' => 'Membership amount must be zero or greater.'], $validationStatus);
    }
    if ($manualPackage && ($packageName === '' ||
        filter_var($durationDays, FILTER_VALIDATE_INT) === false || (int)$durationDays < 1)) {
        responseJson(['success' => false, 'message' => 'Enter a package name and a duration of at least one day.'], $validationStatus);
    }
    $cashPayment = $data['cash_payment'] ?? ($current['cash_payment'] ?? 0);
    $onlinePayment = $data['online_payment'] ?? ($current['online_payment'] ?? 0);
    if (!is_numeric($cashPayment) || (float)$cashPayment < 0 || !is_numeric($onlinePayment) || (float)$onlinePayment < 0) {
        responseJson(['success' => false, 'message' => 'Payment amounts must be zero or greater.'], $validationStatus);
    }
    $cashPayment = round((float)$cashPayment, 2);
    $onlinePayment = round((float)$onlinePayment, 2);
    if ($cashPayment + $onlinePayment > (float)$membershipAmount) {
        responseJson(['success' => false, 'message' => 'Paid amount cannot exceed the membership amount.'], $validationStatus);
    }
    $remainingAmount = max(round((float)$membershipAmount - $cashPayment - $onlinePayment, 2), 0);
    if (array_key_exists('due_amount', $data) || array_key_exists('remaining_amount', $data)) {
        $dueAmountValue = $data['due_amount'] ?? $data['remaining_amount'];
        if (!is_numeric($dueAmountValue) || (float)$dueAmountValue < 0) {
            responseJson(['success' => false, 'message' => 'Due amount must be zero or greater.'], $validationStatus);
        }
        $remainingAmount = round((float)$dueAmountValue, 2);
    }
    $paymentDate = !empty($data['payment_date']) ? memberDate($data['payment_date'], 'Payment date', $validationStatus) : date('Y-m-d');
    $paymentPurpose = 'membership';
    $photoPath = $current['photo'] ?? null;

    try {
        $pdo->beginTransaction();
        if ($method === 'POST') {
            $stmt = $pdo->prepare('SELECT id, deleted_at FROM members WHERE creation_key = :key FOR UPDATE');
            $stmt->execute(['key' => $creationKey]);
            $previous = $stmt->fetch();
            if ($previous) {
                if ($previous['deleted_at'] !== null) {
                    $pdo->rollBack();
                    responseJson(['success' => false, 'message' => 'This member request was already completed and the member is archived.'], 409);
                }
                $previousMember = memberRows($pdo, (int)$previous['id']);
                $pdo->commit();
                responseJson(['success' => true, 'duplicate' => true, 'message' => 'Member already created for this request.', 'data' => $previousMember]);
            }

            $stmt = $pdo->prepare('SELECT id FROM members WHERE mobile_number = :mobile_number AND deleted_at IS NULL LIMIT 1 FOR UPDATE');
            $stmt->execute(['mobile_number' => $mobileNumber]);
            if ($stmt->fetchColumn()) {
                $pdo->rollBack();
                responseJson(['success' => false, 'message' => 'A member with this mobile number already exists.'], 409);
            }

            $photoPath = handleFileUpload('photo', $photoPath);
            $stmt = $pdo->prepare('INSERT INTO members
                (full_name, mobile_number, joining_date, start_date, end_date, package_id,
                 package_name_snapshot, duration_days_snapshot, membership_amount,
                 payment_due_date, cash_payment, online_payment, remaining_amount, whatsapp_added,
                 join_message_status, renewal_message_status, photo, creation_key)
                VALUES (:full_name, :mobile_number, :joining_date, :start_date, :end_date, :package_id,
                        :package_name_snapshot, :duration_days_snapshot, :membership_amount, :payment_due_date,
                        :cash_payment, :online_payment, :remaining_amount,
                        "no", "pending", "pending", :photo, :creation_key)');
            $stmt->execute([
                'full_name' => $fullName, 'mobile_number' => $mobileNumber, 'joining_date' => $joiningDate,
                'start_date' => $startDate, 'end_date' => $endDate, 'package_id' => $packageId,
                'package_name_snapshot' => $packageNameSnapshot, 'duration_days_snapshot' => $durationDaysSnapshot,
                'membership_amount' => $membershipAmount, 'payment_due_date' => $dueDate,
                'cash_payment' => $cashPayment, 'online_payment' => $onlinePayment,
                'remaining_amount' => $remainingAmount, 'photo' => $photoPath, 'creation_key' => $creationKey,
            ]);
            $memberId = (int)$pdo->lastInsertId();
            $paymentGroupKey = 'member-' . substr(hash('sha256', (string)$creationKey), 0, 56);
            recordMemberPayment($pdo, $memberId, $cashPayment, 'cash', $startDate, $remainingAmount, null,
                $paymentPurpose, $paymentGroupKey, $membershipAmount, $dueDate, $paymentDate);
            recordMemberPayment($pdo, $memberId, $onlinePayment, 'online', $startDate, $remainingAmount, null,
                $paymentPurpose, $paymentGroupKey, $membershipAmount, $dueDate, $paymentDate);
            $message = 'Member created successfully.';
            $status = 201;
        } else {
            $photoPath = handleFileUpload('photo', $photoPath);
            $memberId = (int)$id;
            $dueAmountChanged = round((float)($current['remaining_amount'] ?? 0), 2) !== $remainingAmount;
            $resetWhatsAppStatus = $dueAmountChanged
                ? ', whatsapp_status = "pending", whatsapp_sent_at = NULL'
                : '';
            $stmt = $pdo->prepare('UPDATE members SET full_name = :full_name, mobile_number = :mobile_number,
                joining_date = :joining_date, start_date = :start_date, end_date = :end_date, package_id = :package_id,
                package_name_snapshot = :package_name_snapshot, duration_days_snapshot = :duration_days_snapshot,
                membership_amount = :membership_amount, payment_due_date = :payment_due_date,
                cash_payment = :cash_payment, online_payment = :online_payment, remaining_amount = :remaining_amount,
                photo = :photo' . $resetWhatsAppStatus . ' WHERE id = :id AND deleted_at IS NULL');
            $stmt->execute([
                'full_name' => $fullName, 'mobile_number' => $mobileNumber, 'joining_date' => $joiningDate,
                'start_date' => $startDate, 'end_date' => $endDate, 'package_id' => $packageId,
                'package_name_snapshot' => $packageNameSnapshot, 'duration_days_snapshot' => $durationDaysSnapshot,
                'membership_amount' => $membershipAmount, 'payment_due_date' => $dueDate,
                'cash_payment' => $cashPayment, 'online_payment' => $onlinePayment,
                'remaining_amount' => $remainingAmount, 'photo' => $photoPath, 'id' => $memberId,
            ]);

            $cashDelta = round($cashPayment - (float)$current['cash_payment'], 2);
            $onlineDelta = round($onlinePayment - (float)$current['online_payment'], 2);
            $balanceAfterCashChange = max(round((float)$membershipAmount - $cashPayment - (float)$current['online_payment'], 2), 0);
            $paymentGroupKey = 'member-edit-' . substr(hash('sha256', uniqid((string)$memberId, true)), 0, 56);
            recordMemberPayment($pdo, $memberId, $cashDelta, 'cash', $startDate, $balanceAfterCashChange,
                'member-edit-cash-' . substr(hash('sha256', $paymentGroupKey), 0, 48), $paymentPurpose,
                $paymentGroupKey, $membershipAmount, $dueDate, $paymentDate);
            recordMemberPayment($pdo, $memberId, $onlineDelta, 'online', $startDate, $remainingAmount,
                'member-edit-online-' . substr(hash('sha256', $paymentGroupKey), 0, 45), $paymentPurpose,
                $paymentGroupKey, $membershipAmount, $dueDate, $paymentDate);
            if ($dueAmountChanged) {
                $stmt = $pdo->prepare('UPDATE renewals SET whatsapp_status = "pending", whatsapp_sent_at = NULL
                    WHERE member_id = :member_id ORDER BY id DESC LIMIT 1');
                $stmt->execute(['member_id' => $memberId]);
            }
            $message = 'Member updated successfully.';
            $status = 200;
        }
        $savedMember = memberRows($pdo, $memberId);
        $pdo->commit();
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        if ($photoPath !== ($current['photo'] ?? null)) deleteUploadedFile($photoPath);
        if ($method === 'POST' && $exception instanceof PDOException && $exception->getCode() === '23000') {
            try {
                $stmt = $pdo->prepare('SELECT id, deleted_at FROM members WHERE creation_key = :key');
                $stmt->execute(['key' => $creationKey]);
                $previous = $stmt->fetch();
                if ($previous && $previous['deleted_at'] === null) {
                    error_log($exception->__toString());
                    responseJson(['success' => true, 'duplicate' => true, 'message' => 'Member already created for this request.', 'data' => memberRows($pdo, (int)$previous['id'])]);
                }
                if ($previous) {
                    error_log($exception->__toString());
                    responseJson(['success' => false, 'message' => 'This member request was already completed and the member is archived.'], 409);
                }

                $stmt = $pdo->prepare('SELECT id FROM members WHERE mobile_number = :mobile_number AND deleted_at IS NULL LIMIT 1');
                $stmt->execute(['mobile_number' => $mobileNumber]);
                if ($stmt->fetchColumn()) {
                    error_log($exception->__toString());
                    responseJson(['success' => false, 'message' => 'A member with this mobile number already exists.'], 409);
                }
            } catch (Throwable $reconciliationException) {
                error_log($reconciliationException->__toString());
            }
        }
        if ($method !== 'POST') throw $exception;
        error_log($exception->__toString());
        responseJson(['success' => false, 'message' => $exception->getMessage()], 500);
    }

    if ($current && $photoPath !== ($current['photo'] ?? null)) {
        deleteUploadedFile($current['photo']);
    }
    responseJson(['success' => true, 'message' => $message, 'data' => $savedMember], $status);
}

if ($method === 'DELETE') {
    if (!isset($id) || !ctype_digit((string)$id)) {
        responseJson(['success' => false, 'message' => 'Member id is required'], 400);
    }
    $stmt = $pdo->prepare('UPDATE members SET deleted_at = NOW() WHERE id = :id AND deleted_at IS NULL');
    $stmt->execute(['id' => $id]);
    if (!$stmt->rowCount()) responseJson(['success' => false, 'message' => 'Member not found'], 404);
    responseJson(['success' => true, 'message' => 'Member archived. Payment and renewal history has been retained.']);
}

responseJson(['success' => false, 'message' => 'Method not allowed'], 405);
