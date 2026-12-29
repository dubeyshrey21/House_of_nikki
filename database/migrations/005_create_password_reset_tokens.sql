CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    used_at DATETIME(3) DEFAULT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE KEY uq_password_reset_token_hash (token_hash),
    INDEX idx_password_reset_user (tenant_id, user_id, created_at),
    INDEX idx_password_reset_expiry (expires_at),

    CONSTRAINT fk_password_reset_membership
        FOREIGN KEY (tenant_id, user_id)
        REFERENCES memberships (tenant_id, user_id)
        ON DELETE CASCADE
);
