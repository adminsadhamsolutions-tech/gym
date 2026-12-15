<?php

function apiRequestContext() {
    $method = preg_replace('/[^A-Z]/', '', (string)($_SERVER['REQUEST_METHOD'] ?? 'CLI'));
    $path = parse_url((string)($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH) ?: '/';
    $path = preg_replace('/[^A-Za-z0-9_\/.-]/', '?', $path);
    return trim($method . ' ' . $path);
}

function logServerThrowable(Throwable $exception, $context = 'Unhandled API exception') {
    $context = str_replace(["\r", "\n"], ' ', (string)$context);
    $message = sprintf(
        "[GymERP API] %s [%s] %s in %s:%d\nStack trace:\n%s",
        apiRequestContext(),
        $context,
        get_class($exception) . ': ' . $exception->getMessage(),
        $exception->getFile(),
        $exception->getLine(),
        $exception->getTraceAsString()
    );
    error_log($message);
}

function handleApiUncaughtException(Throwable $exception) {
    $GLOBALS['gym_erp_api_exception_logged'] = true;
    logServerThrowable($exception);

    if (!headers_sent()) {
        header('Content-Type: application/json; charset=UTF-8');
    }
    http_response_code(500);
    echo '{"success":false,"message":"Internal server error."}';
    exit;
}

function logApiFatalShutdown() {
    if (!empty($GLOBALS['gym_erp_api_exception_logged'])) {
        return;
    }

    $error = error_get_last();
    $fatalTypes = [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR];
    if (!$error || !in_array($error['type'], $fatalTypes, true)) {
        return;
    }

    error_log(sprintf(
        "[GymERP API] %s Fatal PHP error: %s in %s:%d",
        apiRequestContext(),
        $error['message'],
        $error['file'],
        $error['line']
    ));

    if (!headers_sent()) {
        header('Content-Type: application/json; charset=UTF-8');
        http_response_code(500);
        echo '{"success":false,"message":"Internal server error."}';
    }
}
