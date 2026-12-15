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

function paymentMigrationTableExists(PDO $pdo, $table) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.tables
                           WHERE table_schema = DATABASE() AND table_name = :table');
    $stmt->execute(['table' => $table]);
    return (int)$stmt->fetchColumn() > 0;
}

function paymentMigrationColumnExists(PDO $pdo, $table, $column) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.columns
                           WHERE table_schema = DATABASE() AND table_name = :table AND column_name = :column');
    $stmt->execute(['table' => $table, 'column' => $column]);
    return (int)$stmt->fetchColumn() > 0;
}

function paymentMigrationIndexExists(PDO $pdo, $table, $index) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.statistics
                           WHERE table_schema = DATABASE() AND table_name = :table AND index_name = :index');
    $stmt->execute(['table' => $table, 'index' => $index]);
    return (int)$stmt->fetchColumn() > 0;
}

$migrationName = '20261212_gym_erp_payment_tracking';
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

foreach (['members', 'packages', 'payments', 'renewals'] as $table) {
    if (!paymentMigrationTableExists($pdo, $table)) {
        throw new RuntimeException('Required table is missing: ' . $table);
    }
}

$columns = [
    'members' => [
        'package_name_snapshot' => 'VARCHAR(255) DEFAULT NULL AFTER `package_id`',
        'duration_days_snapshot' => 'INT DEFAULT NULL AFTER `package_name_snapshot`',
    ],
    'renewals' => [
        'package_name_snapshot' => 'VARCHAR(255) DEFAULT NULL AFTER `package_id`',
        'duration_days_snapshot' => 'INT DEFAULT NULL AFTER `package_name_snapshot`',
    ],
    'payments' => [
        'payment_purpose' => 'VARCHAR(30) NOT NULL DEFAULT "membership" AFTER `renewal_id`',
        'payment_group_key' => 'VARCHAR(100) DEFAULT NULL AFTER `payment_purpose`',
        'total_amount' => 'DECIMAL(10,2) DEFAULT NULL AFTER `payment_group_key`',
        'due_date' => 'DATE DEFAULT NULL AFTER `total_amount`',
    ],
];
foreach ($columns as $table => $tableColumns) {
    foreach ($tableColumns as $column => $definition) {
        if (!paymentMigrationColumnExists($pdo, $table, $column)) {
            $pdo->exec('ALTER TABLE `' . $table . '` ADD COLUMN `' . $column . '` ' . $definition);
        }
    }
}

$pdo->exec('UPDATE payments pay
    LEFT JOIN renewals r ON r.id = pay.renewal_id
    LEFT JOIN members m ON m.id = pay.member_id
    SET pay.payment_group_key = CASE
            WHEN pay.source = "legacy_balance" THEN CONCAT("legacy-member-", pay.member_id)
            ELSE CONCAT("payment-", pay.id)
        END,
        pay.payment_purpose = CASE WHEN pay.source = "renewal" THEN "renewal" ELSE "membership" END,
        pay.total_amount = COALESCE(r.membership_amount, m.membership_amount, 0),
        pay.due_date = CASE WHEN pay.source = "legacy_balance" THEN NULL ELSE m.payment_due_date END
    WHERE pay.payment_group_key IS NULL OR pay.total_amount IS NULL');

if (!paymentMigrationIndexExists($pdo, 'payments', 'uq_payments_group_type')) {
    $pdo->exec('ALTER TABLE `payments` ADD UNIQUE KEY `uq_payments_group_type` (`payment_group_key`, `type`)');
}

$stmt = $pdo->prepare('INSERT INTO schema_migrations (migration) VALUES (:migration)');
$stmt->execute(['migration' => $migrationName]);

$summary = $pdo->query('SELECT COUNT(*) AS payment_count, COALESCE(SUM(amount), 0) AS payment_amount
                        FROM payments')->fetch();
echo 'Payment tracking migration applied to database ' . $dbName . ".\n";
echo 'Payment rows preserved: ' . (int)$summary['payment_count'] . '; recorded amount total: ' . $summary['payment_amount'] . ".\n";
