<?php

function handleFileUpload($field, $existingPath = null) {
    if (!isset($_FILES[$field]) || $_FILES[$field]['error'] === UPLOAD_ERR_NO_FILE) {
        return $existingPath;
    }

    $file = $_FILES[$field];
    if ($file['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
        responseJson(['success' => false, 'message' => 'The photo upload failed. Please try again.'], 400);
    }
    if ($file['size'] > 5 * 1024 * 1024) {
        responseJson(['success' => false, 'message' => 'Photos must be 5 MB or smaller.'], 413);
    }

    $imageInfo = getimagesize($file['tmp_name']);
    $fileInfo = new finfo(FILEINFO_MIME_TYPE);
    $mimeToExtension = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
    ];
    $mime = $fileInfo->file($file['tmp_name']);
    if (!$imageInfo || ($imageInfo['mime'] ?? '') !== $mime) {
        responseJson(['success' => false, 'message' => 'The uploaded file is not a valid image.'], 415);
    }
    if (!$imageInfo || !isset($mimeToExtension[$mime])) {
        responseJson(['success' => false, 'message' => 'Upload a JPEG, PNG, or WebP image.'], 415);
    }

    $uploadDir = __DIR__ . '/../uploads/members';
    if (!is_dir($uploadDir) && !mkdir($uploadDir, 0755, true) && !is_dir($uploadDir)) {
        responseJson(['success' => false, 'message' => 'Could not prepare the photo upload directory.'], 500);
    }

    $fileName = bin2hex(random_bytes(16)) . '.' . $mimeToExtension[$mime];
    $destination = $uploadDir . DIRECTORY_SEPARATOR . $fileName;
    if (!move_uploaded_file($file['tmp_name'], $destination)) {
        responseJson(['success' => false, 'message' => 'Could not save the uploaded photo.'], 500);
    }

    return 'uploads/members/' . $fileName;
}

function deleteUploadedFile($relativePath) {
    if (!$relativePath || strpos($relativePath, 'uploads/members/') !== 0) return;
    $path = realpath(__DIR__ . '/../' . $relativePath);
    $uploadRoot = realpath(__DIR__ . '/../uploads/members');
    if ($path && $uploadRoot && strpos($path, $uploadRoot . DIRECTORY_SEPARATOR) === 0 && is_file($path)) {
        unlink($path);
    }
}
