<?php
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../helpers/response.php';
require_once __DIR__ . '/../helpers/authMiddleware.php';

requireAuth();
$method = $_SERVER['REQUEST_METHOD'];
if (!empty($_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'])) {
    $method = $_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'];
}

if ($method === 'GET') {
    if (isset($id) && ctype_digit((string)$id)) {
        $stmt = $pdo->prepare('SELECT * FROM packages WHERE id = :id');
        $stmt->execute(['id' => $id]);
        $package = $stmt->fetch();
        if (!$package) responseJson(['success' => false, 'message' => 'Package not found'], 404);
        responseJson(['success' => true, 'data' => $package]);
    }
    responseJson(['success' => true, 'data' => $pdo->query('SELECT * FROM packages ORDER BY id DESC')->fetchAll()]);
}

if ($method === 'POST' || $method === 'PUT') {
    if ($method === 'PUT' && (!isset($id) || !ctype_digit((string)$id))) {
        responseJson(['success' => false, 'message' => 'Package id is required'], 400);
    }
    $data = $_POST ?: json_decode(file_get_contents('php://input'), true);
    $name = trim((string)($data['name'] ?? ''));
    $price = $data['price'] ?? null;
    $durationDays = $data['duration_days'] ?? null;
    if ($name === '' || !is_numeric($price) || (float)$price < 0 ||
        filter_var($durationDays, FILTER_VALIDATE_INT) === false || (int)$durationDays < 1) {
        responseJson(['success' => false, 'message' => 'Enter a package name, non-negative price, and duration of at least one day.'], 422);
    }

    if ($method === 'POST') {
        $stmt = $pdo->prepare('INSERT INTO packages (name, price, duration_days) VALUES (:name, :price, :duration_days)');
        $stmt->execute(['name' => $name, 'price' => $price, 'duration_days' => $durationDays]);
        responseJson(['success' => true, 'message' => 'Package created successfully', 'data' => ['id' => $pdo->lastInsertId()]], 201);
    }

    $stmt = $pdo->prepare('UPDATE packages SET name = :name, price = :price, duration_days = :duration_days WHERE id = :id');
    $stmt->execute(['name' => $name, 'price' => $price, 'duration_days' => $durationDays, 'id' => $id]);
    $stmt = $pdo->prepare('SELECT * FROM packages WHERE id = :id');
    $stmt->execute(['id' => $id]);
    $package = $stmt->fetch();
    if (!$package) responseJson(['success' => false, 'message' => 'Package not found'], 404);
    responseJson(['success' => true, 'message' => 'Package updated successfully', 'data' => $package]);
}

if ($method === 'DELETE') {
    if (!isset($id) || !ctype_digit((string)$id)) responseJson(['success' => false, 'message' => 'Package id is required'], 400);
    $stmt = $pdo->prepare('DELETE FROM packages WHERE id = :id');
    $stmt->execute(['id' => $id]);
    if (!$stmt->rowCount()) responseJson(['success' => false, 'message' => 'Package not found'], 404);
    responseJson(['success' => true, 'message' => 'Package deleted successfully']);
}

responseJson(['success' => false, 'message' => 'Method not allowed'], 405);
