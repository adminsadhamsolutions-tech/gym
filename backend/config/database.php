<?php
require_once __DIR__ . '/../helpers/errorLogger.php';
require_once __DIR__ . '/env.php';

$dbHost = appEnv('DB_HOST', '127.0.0.1');
$dbName = appEnv('DB_NAME', 'gym_erp');
$dbUser = appEnv('DB_USER', 'root');
$dbPass = appEnv('DB_PASS', '');

try {
    $pdo = new PDO("mysql:host=$dbHost;dbname=$dbName;charset=utf8mb4", $dbUser, $dbPass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (PDOException $exception) {
    logServerThrowable($exception, 'Database connection failed');
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Database connection failed.']);
    exit;
}
