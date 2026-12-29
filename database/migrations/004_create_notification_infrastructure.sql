CREATE TABLE IF NOT EXISTS email_outbox (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    recipient_email VARCHAR(190) NOT NULL,
    template_key VARCHAR(100) NOT NULL,
    payload JSON NOT NULL,
    idempotency_key VARCHAR(190) NOT NULL,
    status ENUM('PENDING','PROCESSING','SENT','FAILED')
        NOT NULL DEFAULT 'PENDING',
    attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    max_attempts SMALLINT UNSIGNED NOT NULL DEFAULT 5,
    available_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    locked_at DATETIME(3) DEFAULT NULL,
    sent_at DATETIME(3) DEFAULT NULL,
    last_error TEXT DEFAULT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE KEY uq_email_outbox_idempotency (idempotency_key),
    INDEX idx_email_outbox_queue (status, available_at, id),
    INDEX idx_email_outbox_tenant_user (tenant_id, user_id, created_at),

    CONSTRAINT fk_email_outbox_membership
        FOREIGN KEY (tenant_id, user_id)
        REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS sse_connection_tickets (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ticket_hash CHAR(64) NOT NULL,
    tenant_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    session_id CHAR(36) NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    consumed_at DATETIME(3) DEFAULT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE KEY uq_sse_ticket_hash (ticket_hash),
    INDEX idx_sse_ticket_expiry (expires_at),
    INDEX idx_sse_ticket_session (session_id),

    CONSTRAINT fk_sse_ticket_membership
        FOREIGN KEY (tenant_id, user_id)
        REFERENCES memberships (tenant_id, user_id),

    CONSTRAINT fk_sse_ticket_session
        FOREIGN KEY (session_id)
        REFERENCES user_sessions (session_id)
        ON DELETE CASCADE
);
