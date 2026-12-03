-- JPM AI Quotation Library — core schema
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE users (
    id            BIGSERIAL PRIMARY KEY,
    username      VARCHAR(80)  NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL,
    full_name     VARCHAR(150) NOT NULL,
    email         VARCHAR(200),
    enabled       BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE TABLE roles (id BIGSERIAL PRIMARY KEY, name VARCHAR(40) NOT NULL UNIQUE);
CREATE TABLE user_roles (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id BIGINT NOT NULL REFERENCES roles(id),
    PRIMARY KEY (user_id, role_id)
);
INSERT INTO roles(name) VALUES ('ADMIN'), ('MANAGER'), ('USER');

CREATE TABLE categories (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(120) NOT NULL,
    description VARCHAR(500),
    status      VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ARCHIVED')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  VARCHAR(80),
    updated_by  VARCHAR(80)
);
CREATE UNIQUE INDEX ux_categories_name ON categories (lower(name));

CREATE TABLE quotation_books (
    id          BIGSERIAL PRIMARY KEY,
    category_id BIGINT       NOT NULL REFERENCES categories(id),
    book_number VARCHAR(40)  NOT NULL,
    name        VARCHAR(200) NOT NULL,
    description VARCHAR(500),
    total_pages INTEGER,
    status      VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ARCHIVED')),
    remarks     VARCHAR(500),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  VARCHAR(80),
    updated_by  VARCHAR(80)
);
CREATE UNIQUE INDEX ux_books_number ON quotation_books (lower(book_number));
CREATE UNIQUE INDEX ux_books_name   ON quotation_books (lower(name));
CREATE INDEX ix_books_category ON quotation_books (category_id);

CREATE TABLE uploaded_documents (
    id                BIGSERIAL PRIMARY KEY,
    book_id           BIGINT       NOT NULL REFERENCES quotation_books(id),
    original_filename VARCHAR(300) NOT NULL,
    content_type      VARCHAR(100) NOT NULL,
    size_bytes        BIGINT       NOT NULL,
    sha256            VARCHAR(64)   NOT NULL,
    storage_key       VARCHAR(400) NOT NULL,
    kind              VARCHAR(10)  NOT NULL CHECK (kind IN ('PDF','IMAGE')),
    source            VARCHAR(10)  NOT NULL CHECK (source IN ('BULK','CAMERA')),
    page_count        INTEGER,
    status            VARCHAR(20)  NOT NULL DEFAULT 'UPLOADED',
    uploaded_by       VARCHAR(80),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ux_document_book_hash UNIQUE (book_id, sha256)   -- duplicate-upload prevention
);

CREATE TABLE document_pages (
    id            BIGSERIAL PRIMARY KEY,
    document_id   BIGINT  NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
    page_number   INTEGER NOT NULL,
    image_key     VARCHAR(400),
    status        VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING','PROCESSING','EXTRACTED','BLANK','FAILED')),
    error         VARCHAR(1000),
    ocr_text      TEXT,
    attempts      INTEGER NOT NULL DEFAULT 0,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ux_page UNIQUE (document_id, page_number)
);

CREATE TABLE suppliers (
    id        BIGSERIAL PRIMARY KEY,
    name      VARCHAR(250) NOT NULL,
    name_norm VARCHAR(250) NOT NULL UNIQUE,
    address   VARCHAR(500),
    phone     VARCHAR(60),
    email     VARCHAR(200),
    gstin     VARCHAR(20),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE machines (
    id BIGSERIAL PRIMARY KEY, name VARCHAR(250) NOT NULL, name_norm VARCHAR(250) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE materials (
    id BIGSERIAL PRIMARY KEY, name VARCHAR(250) NOT NULL, name_norm VARCHAR(250) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE processing_jobs (
    id              BIGSERIAL PRIMARY KEY,
    document_id     BIGINT NOT NULL REFERENCES uploaded_documents(id) ON DELETE CASCADE,
    idempotency_key VARCHAR(100) NOT NULL UNIQUE,
    status          VARCHAR(20) NOT NULL DEFAULT 'QUEUED'
                    CHECK (status IN ('QUEUED','RUNNING','COMPLETED','PARTIAL','FAILED')),
    total_pages     INTEGER NOT NULL DEFAULT 0,
    processed_pages INTEGER NOT NULL DEFAULT 0,
    failed_pages    INTEGER NOT NULL DEFAULT 0,
    attempts        INTEGER NOT NULL DEFAULT 0,
    error           VARCHAR(1000),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE quotations (
    id               BIGSERIAL PRIMARY KEY,
    page_id          BIGINT  NOT NULL REFERENCES document_pages(id) ON DELETE CASCADE,
    end_page_number  INTEGER,                          -- set when a quotation spans several pages
    book_id          BIGINT  NOT NULL REFERENCES quotation_books(id),
    category_id      BIGINT  NOT NULL REFERENCES categories(id),
    supplier_id      BIGINT  REFERENCES suppliers(id),
    quotation_no     VARCHAR(120),
    quotation_date   DATE,
    validity_date    DATE,
    reference_no     VARCHAR(120),
    ai_summary       TEXT,
    basic_amount     NUMERIC(16,2),
    discount         NUMERIC(16,2),
    gst_percent      NUMERIC(6,2),
    gst_amount       NUMERIC(16,2),
    transport_charges    NUMERIC(16,2),
    installation_charges NUMERIC(16,2),
    other_charges    NUMERIC(16,2),
    grand_total      NUMERIC(16,2),
    payment_terms    TEXT,
    delivery_period  TEXT,
    warranty         TEXT,
    installation_details TEXT,
    other_conditions TEXT,
    status           VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                     CHECK (status IN ('DRAFT','NEEDS_REVIEW','VERIFIED','REJECTED')),
    field_meta       JSONB NOT NULL DEFAULT '{}'::jsonb,   -- per-field confidence / evidence / status
    active           BOOLEAN NOT NULL DEFAULT TRUE,
    search_text      TEXT NOT NULL DEFAULT '',             -- normalised text maintained by the service
    search_tsv       TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', search_text)) STORED,
    version          BIGINT NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by       VARCHAR(80),
    updated_by       VARCHAR(80)
);
CREATE INDEX ix_q_book      ON quotations (book_id);
CREATE INDEX ix_q_category  ON quotations (category_id);
CREATE INDEX ix_q_supplier  ON quotations (supplier_id);
CREATE INDEX ix_q_date      ON quotations (quotation_date);
CREATE INDEX ix_q_status    ON quotations (status) WHERE active;
CREATE INDEX ix_q_page      ON quotations (page_id);
CREATE INDEX ix_q_tsv       ON quotations USING GIN (search_tsv);
CREATE INDEX ix_q_trgm      ON quotations USING GIN (search_text gin_trgm_ops);

CREATE TABLE quotation_items (
    id            BIGSERIAL PRIMARY KEY,
    quotation_id  BIGINT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    line_no       INTEGER NOT NULL DEFAULT 1,
    machine_id    BIGINT REFERENCES machines(id),
    material_id   BIGINT REFERENCES materials(id),
    item_name     VARCHAR(300),
    model_number  VARCHAR(120),
    brand         VARCHAR(120),
    capacity      VARCHAR(120),
    specifications TEXT,
    description   TEXT,
    quantity      NUMERIC(14,3),
    unit          VARCHAR(30),
    unit_rate     NUMERIC(16,2),
    amount        NUMERIC(16,2)
);
CREATE INDEX ix_qi_quotation ON quotation_items (quotation_id);
CREATE INDEX ix_qi_name_trgm ON quotation_items USING GIN (lower(item_name) gin_trgm_ops);

CREATE TABLE ai_analyses (
    id           BIGSERIAL PRIMARY KEY,
    page_id      BIGINT NOT NULL REFERENCES document_pages(id) ON DELETE CASCADE,
    job_id       BIGINT REFERENCES processing_jobs(id) ON DELETE SET NULL,
    model        VARCHAR(80),
    status       VARCHAR(20) NOT NULL CHECK (status IN ('SUCCESS','FAILED')),
    raw_response JSONB,
    error        VARCHAR(1000),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE quotation_history (
    id           BIGSERIAL PRIMARY KEY,
    quotation_id BIGINT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    changed_by   VARCHAR(80),
    change_type  VARCHAR(30) NOT NULL,
    before_json  JSONB,
    after_json   JSONB,
    changed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE verification_logs (
    id           BIGSERIAL PRIMARY KEY,
    quotation_id BIGINT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    action       VARCHAR(30) NOT NULL,   -- APPROVED / REJECTED / SAVED_DRAFT / RETRY
    performed_by VARCHAR(80),
    note         VARCHAR(1000),
    performed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE audit_logs (
    id BIGSERIAL PRIMARY KEY, actor VARCHAR(80), action VARCHAR(60) NOT NULL,
    entity VARCHAR(60), entity_id VARCHAR(60), detail VARCHAR(1000),
    at TIMESTAMPTZ NOT NULL DEFAULT now()
);
