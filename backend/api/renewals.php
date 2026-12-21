<?php
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../helpers/response.php';
require_once __DIR__ . '/../helpers/authMiddleware.php';

requireAuth();
$method = $_SERVER['REQUEST_METHOD'];
$id = $segments[1] ?? null;

function renewalDate($value, $field) {
    $date = DateTime::createFromFormat('!Y-m-d', (string)$value);
    if (!$date || $date->format('Y-m-d') !== (string)$value) {
        responseJson(['success' => false, 'message' => "$field must be a valid date (YYYY-MM-DD)."], 422);
    }
    return $date->format('Y-m-d');
}

if ($method === 'GET') {
    $dateFrom = !empty($_GET['from']) ? renewalDate($_GET['from'], 'Start date') : null;
    $dateTo = !empty($_GET['to']) ? renewalDate($_GET['to'], 'End date') : null;
    if ($dateFrom !== null && $dateTo !== null && $dateFrom > $dateTo) {
        responseJson(['success' => false, 'message' => 'Start date cannot be after end date.'], 422);
    }
    $status = $_GET['status'] ?? '';
    if (!in_array($status, ['', 'all', 'overdue', 'due_today', 'upcoming'], true)) {
        responseJson(['success' => false, 'message' => 'Select a supported renewal status.'], 422);
    }
    $search = trim((string)($_GET['search'] ?? ''));

    if (($_GET['view'] ?? '') === 'due') {
        $memberColumns = array_fill_keys($pdo->query('SHOW COLUMNS FROM members')->fetchAll(PDO::FETCH_COLUMN, 0), true);
        $packageName = isset($memberColumns['package_name_snapshot'])
            ? 'COALESCE(m.package_name_snapshot, p.name)'
            : 'p.name';
        $durationDays = isset($memberColumns['duration_days_snapshot'])
            ? 'COALESCE(m.duration_days_snapshot, p.duration_days)'
            : 'p.duration_days';
        $sql = 'SELECT m.id AS member_id, m.full_name, m.mobile_number,
                       ' . $packageName . ' AS package_name,
                       m.start_date, m.joining_date, m.end_date,
                       ' . $durationDays . ' AS duration_days,
                       m.end_date AS renewal_date, COALESCE(m.membership_amount, p.price, 0) AS amount,
                       COALESCE(m.remaining_amount, GREATEST(COALESCE(m.membership_amount, p.price, 0) - m.cash_payment - m.online_payment, 0)) AS remaining_amount,
                       CASE WHEN COALESCE(m.remaining_amount, GREATEST(COALESCE(m.membership_amount, p.price, 0) - m.cash_payment - m.online_payment, 0)) <= 0 THEN "paid"
                            WHEN m.cash_payment + m.online_payment > 0 THEN "partially_paid"
                            ELSE "unpaid" END AS payment_status,
                       CASE WHEN m.end_date < CURRENT_DATE() THEN "overdue"
                            WHEN m.end_date = CURRENT_DATE() THEN "due_today"
                            ELSE "upcoming" END AS renewal_status
                FROM members m LEFT JOIN packages p ON p.id = m.package_id
                WHERE m.deleted_at IS NULL';
        $params = [];
        if ($dateFrom !== null) {
            $sql .= ' AND m.end_date >= :date_from';
            $params['date_from'] = $dateFrom;
        }
        if ($dateTo !== null) {
            $sql .= ' AND m.end_date <= :date_to';
            $params['date_to'] = $dateTo;
        }
        if ($search !== '') {
            $sql .= ' AND (m.full_name LIKE :search_name OR m.mobile_number LIKE :search_mobile OR ' . $packageName . ' LIKE :search_package)';
            $searchTerm = '%' . $search . '%';
            $params['search_name'] = $searchTerm;
            $params['search_mobile'] = $searchTerm;
            $params['search_package'] = $searchTerm;
        }
        if ($status === 'overdue') {
            $sql .= ' AND m.end_date < CURRENT_DATE()';
        } elseif ($status === 'due_today') {
            $sql .= ' AND m.end_date = CURRENT_DATE()';
        } elseif ($status === 'upcoming') {
            $sql .= ' AND m.end_date > CURRENT_DATE()';
        }
        $sql .= ' ORDER BY m.end_date ASC, m.full_name ASC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        responseJson(['success' => true, 'data' => $stmt->fetchAll()]);
    }

    $renewalColumns = array_fill_keys($pdo->query('SHOW COLUMNS FROM renewals')->fetchAll(PDO::FETCH_COLUMN, 0), true);
    $renewalPackageName = isset($renewalColumns['package_name_snapshot'])
        ? 'COALESCE(r.package_name_snapshot, p.name)'
        : 'p.name';
    $sql = 'SELECT r.id, r.member_id, r.package_id, r.start_date, r.old_end_date, r.new_end_date,
                   r.duration_days, r.membership_amount, r.amount, r.renewal_date, r.notes,
                   m.full_name, m.mobile_number, r.whatsapp_status, r.whatsapp_sent_at,
                   ' . $renewalPackageName . ' AS package_name,
                   CASE WHEN r.new_end_date < CURRENT_DATE() THEN "overdue"
                        WHEN r.new_end_date = CURRENT_DATE() THEN "due_today"
                        ELSE "upcoming" END AS renewal_status,
                   CASE WHEN r.id = (SELECT MAX(r2.id) FROM renewals r2 WHERE r2.member_id = r.member_id)
                        THEN 1 ELSE 0 END AS is_latest,
                   CASE WHEN r.membership_amount IS NULL THEN "not recorded"
                        WHEN r.amount >= r.membership_amount THEN "paid"
                        WHEN r.amount > 0 THEN "partially_paid"
                        ELSE "unpaid" END AS payment_status
            FROM renewals r
            LEFT JOIN members m ON m.id = r.member_id
            LEFT JOIN packages p ON p.id = r.package_id
            WHERE 1 = 1';
    $params = [];
    if ($dateFrom !== null) {
        $sql .= ' AND r.new_end_date >= :date_from';
        $params['date_from'] = $dateFrom;
    }
    if ($dateTo !== null) {
        $sql .= ' AND r.new_end_date <= :date_to';
        $params['date_to'] = $dateTo;
    }
    if ($search !== '') {
        $sql .= ' AND (m.full_name LIKE :search_name OR m.mobile_number LIKE :search_mobile OR ' . $renewalPackageName . ' LIKE :search_package)';
        $searchTerm = '%' . $search . '%';
        $params['search_name'] = $searchTerm;
        $params['search_mobile'] = $searchTerm;
        $params['search_package'] = $searchTerm;
    }
    if ($status === 'overdue') {
        $sql .= ' AND r.new_end_date < CURRENT_DATE()';
    } elseif ($status === 'due_today') {
        $sql .= ' AND r.new_end_date = CURRENT_DATE()';
    } elseif ($status === 'upcoming') {
        $sql .= ' AND r.new_end_date > CURRENT_DATE()';
    }
    $sql .= ' ORDER BY r.renewal_date DESC, r.id DESC';
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    responseJson(['success' => true, 'data' => $stmt->fetchAll()]);
}

if ($method === 'PUT') {
    if (!isset($id) || !ctype_digit((string)$id)) {
        responseJson(['success' => false, 'message' => 'Renewal id is required.'], 400);
    }

    $data = $_POST ?: json_decode(file_get_contents('php://input'), true);
    $startDate = renewalDate($data['start_date'] ?? '', 'Starting date');
    $newEndDate = renewalDate($data['new_end_date'] ?? '', 'Ending date');
    if ($newEndDate < $startDate) {
        responseJson(['success' => false, 'message' => 'Ending date cannot be before starting date.'], 422);
    }
    $durationDays = (int)(new DateTimeImmutable($startDate))->diff(new DateTimeImmutable($newEndDate))->days + 1;
    $notes = trim((string)($data['notes'] ?? ''));

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare('SELECT * FROM renewals WHERE id = :id FOR UPDATE');
        $stmt->execute(['id' => $id]);
        $renewal = $stmt->fetch();
        if (!$renewal) {
            $pdo->rollBack();
            responseJson(['success' => false, 'message' => 'Renewal not found.'], 404);
        }

        $stmt = $pdo->prepare('SELECT id FROM renewals WHERE member_id = :member_id ORDER BY id DESC LIMIT 1 FOR UPDATE');
        $stmt->execute(['member_id' => $renewal['member_id']]);
        if ((int)$stmt->fetchColumn() !== (int)$id) {
            $pdo->rollBack();
            responseJson(['success' => false, 'message' => 'Only the most recent renewal can update the current membership dates.'], 409);
        }

        $stmt = $pdo->prepare('SELECT id FROM members WHERE id = :id AND deleted_at IS NULL FOR UPDATE');
        $stmt->execute(['id' => $renewal['member_id']]);
        if (!$stmt->fetchColumn()) {
            $pdo->rollBack();
            responseJson(['success' => false, 'message' => 'Member not found.'], 404);
        }

        $stmt = $pdo->prepare('UPDATE renewals SET start_date = :start_date, new_end_date = :new_end_date,
                duration_days = :duration_days, notes = :notes WHERE id = :id');
        $stmt->execute([
            'start_date' => $startDate,
            'new_end_date' => $newEndDate,
            'duration_days' => $durationDays,
            'notes' => $notes,
            'id' => $id,
        ]);
        $stmt = $pdo->prepare('UPDATE members SET start_date = :start_date, end_date = :end_date,
                payment_due_date = :payment_due_date WHERE id = :member_id');
        $stmt->execute([
            'start_date' => $startDate,
            'end_date' => $newEndDate,
            'payment_due_date' => $newEndDate,
            'member_id' => $renewal['member_id'],
        ]);
        $stmt = $pdo->prepare('UPDATE payments SET cycle_start_date = :start_date WHERE renewal_id = :renewal_id');
        $stmt->execute(['start_date' => $startDate, 'renewal_id' => $id]);
        $pdo->commit();

        $stmt = $pdo->prepare('SELECT r.id, r.member_id, r.package_id, r.start_date, r.old_end_date,
                                      r.new_end_date, r.duration_days, r.membership_amount, r.amount,
                                      r.renewal_date, r.notes, m.full_name, m.mobile_number,
                                      COALESCE(r.package_name_snapshot, p.name) AS package_name
                               FROM renewals r JOIN members m ON m.id = r.member_id
                               LEFT JOIN packages p ON p.id = r.package_id WHERE r.id = :id');
        $stmt->execute(['id' => $id]);
        responseJson(['success' => true, 'message' => 'Renewal dates updated successfully.', 'data' => $stmt->fetch()]);
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $exception;
    }
}

if ($method === 'POST') {
    $data = $_POST ?: json_decode(file_get_contents('php://input'), true);
    $memberId = $data['member_id'] ?? null;
    $idempotencyKey = $_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? ($data['idempotency_key'] ?? null);
    if (!ctype_digit((string)$memberId)) responseJson(['success' => false, 'message' => 'Member id is required.'], 422);
    if (!$idempotencyKey || strlen((string)$idempotencyKey) < 8 || strlen((string)$idempotencyKey) > 100) {
        responseJson(['success' => false, 'message' => 'A unique renewal request key is required.'], 422);
    }

    $packageId = $data['package_id'] ?? null;
    $packageName = trim((string)($data['package_name'] ?? ''));
    $manualPackage = $packageId === 'manual' || (($packageId === null || $packageId === '') && $packageName !== '');
    if ($manualPackage || $packageId === '') $packageId = null;
    $package = null;
    if ($packageId !== null) {
        if (!ctype_digit((string)$packageId)) responseJson(['success' => false, 'message' => 'Invalid package.'], 422);
        $stmt = $pdo->prepare('SELECT id, name, price, duration_days FROM packages WHERE id = :id');
        $stmt->execute(['id' => $packageId]);
        $package = $stmt->fetch();
        if (!$package) responseJson(['success' => false, 'message' => 'Selected package not found.'], 422);
    }

    $durationDays = $data['duration_days'] ?? ($package['duration_days'] ?? null);
    if ($durationDays !== null && (filter_var($durationDays, FILTER_VALIDATE_INT) === false || (int)$durationDays < 1)) {
        responseJson(['success' => false, 'message' => 'Membership duration must be at least one day.'], 422);
    }
    $manualEndDate = !empty($data['new_end_date']) ? renewalDate($data['new_end_date'], 'Ending date') : null;
    if ($manualEndDate === null && $durationDays === null) {
        responseJson(['success' => false, 'message' => 'Select a package, membership duration, or ending date.'], 422);
    }
    $membershipAmount = $data['membership_amount'] ?? ($package['price'] ?? null);
    if ($manualPackage && ($packageName === '' || !is_numeric($membershipAmount) ||
        (float)$membershipAmount < 0 || filter_var($durationDays, FILTER_VALIDATE_INT) === false ||
        (int)$durationDays < 1)) {
        responseJson(['success' => false, 'message' => 'Enter a package name, non-negative price, and duration of at least one day.'], 422);
    }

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
        $amount = $data['amount'] ?? 0;
        $type = $data['type'] ?? 'cash';
        if (!is_numeric($amount) || (float)$amount < 0 || !in_array($type, ['cash', 'online'], true)) {
            responseJson(['success' => false, 'message' => 'Renewal payment must be non-negative and use cash or online.'], 422);
        }
        $amount = round((float)$amount, 2);
        $cashAmount = $type === 'cash' ? $amount : 0;
        $onlineAmount = $type === 'online' ? $amount : 0;
    }
    $paymentDueDate = !empty($data['payment_due_date'])
        ? renewalDate($data['payment_due_date'], 'Payment due date')
        : null;
    $transactionDate = !empty($data['transaction_date'])
        ? renewalDate($data['transaction_date'], 'Payment date')
        : date('Y-m-d');

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare('SELECT * FROM renewals WHERE idempotency_key = :key');
        $stmt->execute(['key' => $idempotencyKey]);
        $existingRenewal = $stmt->fetch();
        if ($existingRenewal) {
            $pdo->commit();
            responseJson(['success' => true, 'duplicate' => true, 'message' => 'This renewal was already saved.', 'data' => $existingRenewal]);
        }

        $stmt = $pdo->prepare('SELECT * FROM members WHERE id = :id AND deleted_at IS NULL FOR UPDATE');
        $stmt->execute(['id' => $memberId]);
        $member = $stmt->fetch();
        if (!$member) {
            $pdo->rollBack();
            responseJson(['success' => false, 'message' => 'Member not found.'], 404);
        }
        $stmt = $pdo->prepare('SELECT id, new_end_date FROM renewals WHERE idempotency_key = :key FOR UPDATE');
        $stmt->execute(['key' => $idempotencyKey]);
        $existingRenewal = $stmt->fetch();
        if ($existingRenewal) {
            $pdo->commit();
            responseJson(['success' => true, 'duplicate' => true, 'message' => 'This renewal was already saved.', 'data' => $existingRenewal]);
        }

        $today = new DateTimeImmutable('today');
        $oldEnd = new DateTimeImmutable($member['end_date']);
        $startDate = !empty($data['start_date'])
            ? renewalDate($data['start_date'], 'Starting date')
            : ($oldEnd >= $today ? $oldEnd->modify('+1 day')->format('Y-m-d') : $today->format('Y-m-d'));
        if ($manualEndDate !== null) {
            $newEndDate = $manualEndDate;
            $durationDays = (int)(new DateTimeImmutable($startDate))->diff(new DateTimeImmutable($newEndDate))->days + 1;
        } else {
            $newEndDate = (new DateTimeImmutable($startDate))->modify('+' . ((int)$durationDays - 1) . ' days')->format('Y-m-d');
        }
        if ($newEndDate < $startDate) {
            $pdo->rollBack();
            responseJson(['success' => false, 'message' => 'Ending date cannot be before starting date.'], 422);
        }

        $newMembershipAmount = $manualPackage
            ? round((float)$membershipAmount, 2)
            : ($package ? (float)$package['price'] : (float)$member['membership_amount']);
        $packageNameSnapshot = $manualPackage ? $packageName : null;
        $durationDaysSnapshot = $manualPackage ? (int)$durationDays : null;
        $resolvedPackageId = $manualPackage ? null : ($packageId ?? $member['package_id']);
        if ($amount > $newMembershipAmount) {
            $pdo->rollBack();
            responseJson(['success' => false, 'message' => 'Renewal payment exceeds the package amount.'], 422);
        }
        $remaining = round(max($newMembershipAmount - $amount, 0), 2);
        $notes = trim((string)($data['notes'] ?? ''));
        $stmt = $pdo->prepare('INSERT INTO renewals
            (member_id, package_id, package_name_snapshot, duration_days_snapshot, start_date, old_end_date,
             new_end_date, duration_days, membership_amount, amount, idempotency_key, notes)
            VALUES (:member_id, :package_id, :package_name_snapshot, :duration_days_snapshot, :start_date,
                    :old_end_date, :new_end_date, :duration_days, :membership_amount, :amount, :idempotency_key, :notes)');
        $stmt->execute([
            'member_id' => $memberId,
            'package_id' => $resolvedPackageId,
            'package_name_snapshot' => $packageNameSnapshot,
            'duration_days_snapshot' => $durationDaysSnapshot,
            'start_date' => $startDate,
            'old_end_date' => $member['end_date'],
            'new_end_date' => $newEndDate,
            'duration_days' => $durationDays,
            'membership_amount' => $newMembershipAmount,
            'amount' => $amount,
            'idempotency_key' => $idempotencyKey,
            'notes' => $notes,
        ]);
        $renewalId = (int)$pdo->lastInsertId();

        $stmt = $pdo->prepare('UPDATE members SET start_date = :start_date, end_date = :end_date,
                package_id = :package_id, membership_amount = :membership_amount,
                package_name_snapshot = :package_name_snapshot, duration_days_snapshot = :duration_days_snapshot,
                payment_due_date = :payment_due_date, cash_payment = :cash_payment,
                online_payment = :online_payment, remaining_amount = :remaining_amount,
                renewal_message_status = "pending", whatsapp_status = "pending",
                whatsapp_sent_at = NULL
            WHERE id = :id');
        $stmt->execute([
            'start_date' => $startDate,
            'end_date' => $newEndDate,
            'package_id' => $resolvedPackageId,
            'membership_amount' => $newMembershipAmount,
            'package_name_snapshot' => $packageNameSnapshot,
            'duration_days_snapshot' => $durationDaysSnapshot,
            'payment_due_date' => $paymentDueDate ?: $newEndDate,
            'cash_payment' => $cashAmount,
            'online_payment' => $onlineAmount,
            'remaining_amount' => $remaining,
            'id' => $memberId,
        ]);
        if ($amount > 0) {
            $paymentGroupKey = 'renewal-' . substr(hash('sha256', (string)$idempotencyKey), 0, 56);
            $stmt = $pdo->prepare('INSERT INTO payments
                (member_id, amount, type, cycle_start_date, balance_after, transaction_date,
                 source, idempotency_key, renewal_id, payment_purpose, payment_group_key, total_amount, due_date)
                VALUES (:member_id, :amount, :type, :cycle_start_date, :balance_after,
                        :transaction_date, "renewal", :idempotency_key, :renewal_id,
                        "renewal", :payment_group_key, :total_amount, :due_date)');
            foreach (['cash' => $cashAmount, 'online' => $onlineAmount] as $paymentType => $paymentPart) {
                if ($paymentPart <= 0) continue;
                $stmt->execute([
                    'member_id' => $memberId,
                    'amount' => $paymentPart,
                    'type' => $paymentType,
                    'cycle_start_date' => $startDate,
                    'balance_after' => $remaining,
                    'transaction_date' => $transactionDate,
                    'idempotency_key' => hash('sha256', 'renewal-payment-' . $renewalId . ':' . $paymentType),
                    'renewal_id' => $renewalId,
                    'payment_group_key' => $paymentGroupKey,
                    'total_amount' => $newMembershipAmount,
                    'due_date' => $paymentDueDate ?: $newEndDate,
                ]);
            }
        }

        $pdo->commit();
        $stmt = $pdo->prepare('SELECT r.id, r.member_id, r.package_id, r.start_date, r.old_end_date,
                                      r.new_end_date, r.duration_days, r.membership_amount, r.amount,
                                      r.renewal_date, r.notes, m.full_name, m.mobile_number,
                                      COALESCE(r.package_name_snapshot, p.name) AS package_name
                               FROM renewals r JOIN members m ON m.id = r.member_id
                               LEFT JOIN packages p ON p.id = r.package_id WHERE r.id = :id');
        $stmt->execute(['id' => $renewalId]);
        responseJson(['success' => true, 'message' => 'Membership renewed successfully.', 'data' => $stmt->fetch()], 201);
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        if ($exception instanceof PDOException && $exception->getCode() === '23000') {
            $stmt = $pdo->prepare('SELECT * FROM renewals WHERE idempotency_key = :key');
            $stmt->execute(['key' => $idempotencyKey]);
            $existingRenewal = $stmt->fetch();
            if ($existingRenewal) {
                logServerThrowable($exception, 'Duplicate renewal request reconciled');
                responseJson([
                    'success' => true,
                    'duplicate' => true,
                    'message' => 'This renewal was already saved.',
                    'data' => $existingRenewal,
                ]);
            }
        }
        throw $exception;
    }
}

responseJson(['success' => false, 'message' => 'Method not allowed'], 405);
