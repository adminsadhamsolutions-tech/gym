<?php
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../helpers/response.php';
require_once __DIR__ . '/../helpers/authMiddleware.php';

requireAuth();
$method = $_SERVER['REQUEST_METHOD'];
$templateKeys = ['welcome', 'renewal', 'renewal_confirmation', 'pending_payment', 'payment_received'];

if (($segments[1] ?? null) !== 'templates') {
    responseJson(['success' => false, 'message' => 'Settings endpoint not found.'], 404);
}

if ($method === 'GET') {
    $stmt = $pdo->query('SELECT template_key, name, body, updated_at FROM message_templates ORDER BY id');
    responseJson(['success' => true, 'data' => $stmt->fetchAll()]);
}

if ($method === 'PUT' || $method === 'POST') {
    $data = $_POST ?: json_decode(file_get_contents('php://input'), true);
    $templates = $data['templates'] ?? null;
    if (!is_array($templates)) responseJson(['success' => false, 'message' => 'Provide a templates list to save.'], 422);

    $allowedNames = [
        'welcome' => 'New Member Welcome Message',
        'renewal' => 'Membership Renewal Message',
        'renewal_confirmation' => 'Renewal Confirmation',
        'pending_payment' => 'Payment Pending Reminder',
        'payment_received' => 'Payment Received Confirmation',
    ];
    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare('INSERT INTO message_templates (template_key, name, body)
            VALUES (:template_key, :name, :body)
            ON DUPLICATE KEY UPDATE name = VALUES(name), body = VALUES(body)');
        foreach ($templates as $template) {
            $key = $template['template_key'] ?? '';
            $body = trim((string)($template['body'] ?? ''));
            if (!in_array($key, $templateKeys, true) || $body === '' || strlen($body) > 4000) {
                $pdo->rollBack();
                responseJson(['success' => false, 'message' => 'Each template must have a supported type and a message between 1 and 4000 characters.'], 422);
            }
            $stmt->execute(['template_key' => $key, 'name' => $allowedNames[$key], 'body' => $body]);
        }
        $pdo->commit();
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $exception;
    }

    $stmt = $pdo->query('SELECT template_key, name, body, updated_at FROM message_templates ORDER BY id');
    responseJson(['success' => true, 'message' => 'Message templates saved.', 'data' => $stmt->fetchAll()]);
}

responseJson(['success' => false, 'message' => 'Method not allowed.'], 405);
