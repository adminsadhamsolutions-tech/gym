<?php

require_once __DIR__ . '/env.php';

return [
    'secret' => appEnv('JWT_SECRET', ''),
    'issuer' => appEnv('JWT_ISSUER', 'GymERP'),
    'expire' => (int)appEnv('JWT_EXPIRE', 86400),
];
