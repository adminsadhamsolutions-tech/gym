<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$password = readline('Password to hash: ');
if ($password === '') {
    fwrite(STDERR, "A non-empty password is required.\n");
    exit(1);
}

echo password_hash($password, PASSWORD_DEFAULT) . PHP_EOL;
?>