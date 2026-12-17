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

function whatsappMigrationTableExists(PDO $pdo, $table) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.tables
                           WHERE table_schema = DATABASE() AND table_name = :table');
    $stmt->execute(['table' => $table]);
    return (int)$stmt->fetchColumn() > 0;
}

function whatsappMigrationColumnExists(PDO $pdo, $table, $column) {
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.columns
                           WHERE table_schema = DATABASE() AND table_name = :table AND column_name = :column');
    $stmt->execute(['table' => $table, 'column' => $column]);
    return (int)$stmt->fetchColumn() > 0;
}

$migrationName = '20261217_gym_erp_whatsapp_tracking';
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

foreach ([
    'members' => [
        'whatsapp_added' => 'ENUM("yes","no") NOT NULL DEFAULT "no"',
        'join_message_status' => 'ENUM("pending","sent") NOT NULL DEFAULT "pending"',
        'renewal_message_status' => 'ENUM("pending","sent") NOT NULL DEFAULT "pending"',
        'photo' => 'VARCHAR(512) DEFAULT NULL',
        'whatsapp_status' => 'ENUM("pending","sent") NOT NULL DEFAULT "pending"',
        'whatsapp_sent_at' => 'DATETIME DEFAULT NULL',
    ],
    'renewals' => [
        'whatsapp_status' => 'ENUM("pending","sent") NOT NULL DEFAULT "pending"',
        'whatsapp_sent_at' => 'DATETIME DEFAULT NULL',
    ],
] as $table => $columns) {
    if (!whatsappMigrationTableExists($pdo, $table)) {
        throw new RuntimeException('Required table is missing: ' . $table);
    }
    foreach ($columns as $column => $definition) {
        if (!whatsappMigrationColumnExists($pdo, $table, $column)) {
            $pdo->exec('ALTER TABLE `' . $table . '` ADD COLUMN `' . $column . '` ' . $definition);
        }
    }
}

$stmt = $pdo->prepare('INSERT INTO schema_migrations (migration) VALUES (:migration)');
$stmt->execute(['migration' => $migrationName]);
echo 'WhatsApp status migration applied to database ' . $dbName . ".\n";
