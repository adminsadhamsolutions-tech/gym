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

$pdo->exec('CREATE TABLE IF NOT EXISTS schema_migrations (
    migration VARCHAR(191) NOT NULL PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');

$migrationName = '20261221_gym_erp_renewal_confirmation';
$stmt = $pdo->prepare('SELECT COUNT(*) FROM schema_migrations WHERE migration = :migration');
$stmt->execute(['migration' => $migrationName]);
if ((int)$stmt->fetchColumn() > 0) {
    echo "Migration already applied.\n";
    exit;
}

$body = "Hello {name},\n\nThank you for renewing your subscription!\n\nYour subscription has been successfully renewed.\n\nRenewal Amount: ₹{amount}\nRenewal Date: {renewal_date}\nSubscription Start Date: {start_date}\nSubscription End Date: {end_date}\n\nThank you for choosing us!\n\nWe look forward to serving you again.";
$stmt = $pdo->prepare('INSERT IGNORE INTO message_templates (template_key, name, body)
    VALUES ("renewal_confirmation", "Renewal Confirmation", :body)');
$stmt->execute(['body' => $body]);

$stmt = $pdo->prepare('INSERT INTO schema_migrations (migration) VALUES (:migration)');
$stmt->execute(['migration' => $migrationName]);
echo 'Renewal confirmation template migration applied to database ' . $dbName . ".\n";
