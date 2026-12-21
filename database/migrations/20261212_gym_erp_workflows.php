<?php

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/../../backend/config/database.php';

$resolvedHost = gethostbyname($dbHost);
$isLocalHost = in_array(strtolower($dbHost), ['localhost', '127.0.0.1', '::1'], true) ||
    $resolvedHost === '127.0.0.1';
$isLocalTarget = $dbName === 'gym_erp' && $isLocalHost;
$isConfirmedHostingerTarget = $dbName === 'u663442222_gymapi' &&
    getenv('GYM_ERP_CONFIRM_DATABASE') === 'u663442222_gymapi' &&
    $isLocalHost;
if (!$isLocalTarget && !$isConfirmedHostingerTarget) {
    throw new RuntimeException('Refusing this migration target. Local runs require gym_erp; Hostinger runs require explicit confirmation of u663442222_gymapi and a localhost database host.');
}

function migrationTableExists(PDO $pdo, $table) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = :table');
    $stmt->execute(['table' => $table]);
    return (int)$stmt->fetchColumn() > 0;
}

function migrationColumnExists(PDO $pdo, $table, $column) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = :table AND column_name = :column');
    $stmt->execute(['table' => $table, 'column' => $column]);
    return (int)$stmt->fetchColumn() > 0;
}

function migrationIndexExists(PDO $pdo, $table, $index) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = :table AND index_name = :index');
    $stmt->execute(['table' => $table, 'index' => $index]);
    return (int)$stmt->fetchColumn() > 0;
}

function migrationAddColumn(PDO $pdo, $table, $column, $definition) {
    if (!migrationColumnExists($pdo, $table, $column)) {
        $pdo->exec('ALTER TABLE `' . $table . '` ADD COLUMN `' . $column . '` ' . $definition);
    }
}

function migrationAddIndex(PDO $pdo, $table, $index, $type, $columns) {
    if (!migrationIndexExists($pdo, $table, $index)) {
        $pdo->exec('ALTER TABLE `' . $table . '` ADD ' . $type . ' `' . $index . '` (' . $columns . ')');
    }
}

function migrationForeignKeyExists(PDO $pdo, $table, $constraint) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = :table AND constraint_name = :constraint AND constraint_type = "FOREIGN KEY"');
    $stmt->execute(['table' => $table, 'constraint' => $constraint]);
    return (int)$stmt->fetchColumn() > 0;
}

$migrationName = '20261212_gym_erp_workflows';
$pdo->exec('CREATE TABLE IF NOT EXISTS schema_migrations (
    migration VARCHAR(191) NOT NULL PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
$stmt = $pdo->prepare('SELECT COUNT(*) FROM schema_migrations WHERE migration = :migration');
$stmt->execute(['migration' => $migrationName]);
if ((int)$stmt->fetchColumn() > 0) {
    echo "Migration already applied.\n";
    exit;
}

$requiredTables = ['members', 'packages', 'payments'];
foreach ($requiredTables as $table) {
    if (!migrationTableExists($pdo, $table)) {
        throw new RuntimeException('Required table is missing: ' . $table);
    }
}

$pdo->exec('CREATE TABLE IF NOT EXISTS renewals (
    id INT AUTO_INCREMENT PRIMARY KEY,
    member_id INT NOT NULL,
    package_id INT DEFAULT NULL,
    start_date DATE DEFAULT NULL,
    old_end_date DATE NOT NULL,
    new_end_date DATE NOT NULL,
    duration_days INT DEFAULT NULL,
    membership_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    idempotency_key VARCHAR(100) DEFAULT NULL,
    renewal_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    notes TEXT DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_renewals_idempotency_key (idempotency_key),
    KEY ix_renewals_member (member_id),
    CONSTRAINT fk_renewals_member FOREIGN KEY (member_id) REFERENCES members(id),
    CONSTRAINT fk_renewals_package FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');

$pdo->exec('CREATE TABLE IF NOT EXISTS expenses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    category VARCHAR(100) NOT NULL,
    description TEXT DEFAULT NULL,
    amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    date DATE NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');

$pdo->exec('CREATE TABLE IF NOT EXISTS message_templates (
    id INT AUTO_INCREMENT PRIMARY KEY,
    template_key VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    body TEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');

foreach ([
    'members' => [
        'start_date' => 'DATE DEFAULT NULL AFTER `joining_date`',
        'membership_amount' => 'DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER `package_id`',
        'payment_due_date' => 'DATE DEFAULT NULL AFTER `membership_amount`',
        'deleted_at' => 'DATETIME DEFAULT NULL AFTER `payment_due_date`',
        'creation_key' => 'VARCHAR(100) DEFAULT NULL AFTER `deleted_at`',
    ],
    'payments' => [
        'cycle_start_date' => 'DATE DEFAULT NULL AFTER `type`',
        'balance_after' => 'DECIMAL(10,2) DEFAULT NULL AFTER `cycle_start_date`',
        'transaction_date' => 'DATE DEFAULT NULL AFTER `balance_after`',
        'source' => 'VARCHAR(30) NOT NULL DEFAULT "recorded" AFTER `transaction_date`',
        'idempotency_key' => 'VARCHAR(100) DEFAULT NULL AFTER `source`',
        'renewal_id' => 'INT DEFAULT NULL AFTER `idempotency_key`',
    ],
    'renewals' => [
        'package_id' => 'INT DEFAULT NULL AFTER `member_id`',
        'start_date' => 'DATE DEFAULT NULL AFTER `package_id`',
        'old_end_date' => 'DATE NOT NULL',
        'new_end_date' => 'DATE NOT NULL',
        'duration_days' => 'INT DEFAULT NULL AFTER `new_end_date`',
        'membership_amount' => 'DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER `duration_days`',
        'amount' => 'DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER `membership_amount`',
        'idempotency_key' => 'VARCHAR(100) DEFAULT NULL AFTER `amount`',
        'renewal_date' => 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP',
        'notes' => 'TEXT DEFAULT NULL',
    ],
] as $table => $columns) {
    foreach ($columns as $column => $definition) {
        migrationAddColumn($pdo, $table, $column, $definition);
    }
}

migrationAddIndex($pdo, 'members', 'uq_members_creation_key', 'UNIQUE KEY', '`creation_key`');
migrationAddIndex($pdo, 'payments', 'uq_payments_idempotency_key', 'UNIQUE KEY', '`idempotency_key`');
migrationAddIndex($pdo, 'payments', 'ix_payments_renewal_id', 'KEY', '`renewal_id`');
migrationAddIndex($pdo, 'renewals', 'uq_renewals_idempotency_key', 'UNIQUE KEY', '`idempotency_key`');
if (!migrationForeignKeyExists($pdo, 'payments', 'fk_payments_renewal')) {
    $pdo->exec('ALTER TABLE payments ADD CONSTRAINT fk_payments_renewal FOREIGN KEY (renewal_id) REFERENCES renewals(id) ON DELETE SET NULL');
}

$pdo->exec('UPDATE members SET start_date = joining_date WHERE start_date IS NULL');
$pdo->exec('UPDATE members
    SET membership_amount = cash_payment + online_payment + remaining_amount
    WHERE membership_amount = 0 AND cash_payment + online_payment + remaining_amount > 0');
$pdo->exec('UPDATE members SET payment_due_date = end_date WHERE payment_due_date IS NULL');
$pdo->exec('UPDATE payments SET transaction_date = DATE(created_at)
    WHERE transaction_date IS NULL AND source = "recorded"');

$pdo->exec('INSERT IGNORE INTO payments
    (member_id, amount, type, cycle_start_date, balance_after, transaction_date, source, idempotency_key)
    SELECT id, cash_payment, "cash", COALESCE(start_date, joining_date), NULL, NULL,
           "legacy_balance", CONCAT("legacy-member-", id, "-cash")
    FROM members WHERE cash_payment > 0');
$pdo->exec('INSERT IGNORE INTO payments
    (member_id, amount, type, cycle_start_date, balance_after, transaction_date, source, idempotency_key)
    SELECT id, online_payment, "online", COALESCE(start_date, joining_date), NULL, NULL,
           "legacy_balance", CONCAT("legacy-member-", id, "-online")
    FROM members WHERE online_payment > 0');

$templates = [
    ['welcome', 'New Member Welcome Message', 'Hi {name}! Welcome to {package}. Your membership starts on {start_date} and ends on {end_date}. Amount: ₹{amount}.'],
    ['renewal', 'Membership Renewal Message', 'Hi {name}! Your {package} membership has been renewed from {start_date} until {end_date}. Amount: ₹{amount}.'],
    ['renewal_confirmation', 'Renewal Confirmation', "Hello {name},\n\nThank you for renewing your subscription!\n\nYour subscription has been successfully renewed.\n\nRenewal Amount: ₹{amount}\nRenewal Date: {renewal_date}\nSubscription Start Date: {start_date}\nSubscription End Date: {end_date}\n\nThank you for choosing us!\n\nWe look forward to serving you again."],
    ['pending_payment', 'Payment Pending Reminder', 'Hi {name}, ₹{amount} is pending for your {package} membership. Please pay by {due_date}.'],
    ['payment_received', 'Payment Received Confirmation', 'Hi {name}, we received ₹{amount} for your {package} membership. Valid until {end_date}.'],
];
$stmt = $pdo->prepare('INSERT IGNORE INTO message_templates (template_key, name, body) VALUES (:template_key, :name, :body)');
foreach ($templates as $template) {
    $stmt->execute(['template_key' => $template[0], 'name' => $template[1], 'body' => $template[2]]);
}

$stmt = $pdo->prepare('INSERT INTO schema_migrations (migration) VALUES (:migration)');
$stmt->execute(['migration' => $migrationName]);

$baseline = $pdo->query('SELECT COUNT(*) AS member_count, SUM(cash_payment) AS cash_total,
    SUM(online_payment) AS online_total, SUM(remaining_amount) AS due_total
    FROM members')->fetch();
$paymentCount = (int)$pdo->query('SELECT COUNT(*) FROM payments')->fetchColumn();
$legacyCount = (int)$pdo->query('SELECT COUNT(*) FROM payments WHERE source = "legacy_balance"')->fetchColumn();

echo 'Migration applied to database ' . $dbName . ".\n";
echo 'Members: ' . (int)$baseline['member_count'] . "; cash: " . $baseline['cash_total'] .
    "; online: " . $baseline['online_total'] . "; outstanding: " . $baseline['due_total'] . ".\n";
echo 'Payment rows: ' . $paymentCount . "; legacy balance rows (unknown transaction date): " . $legacyCount . ".\n";
