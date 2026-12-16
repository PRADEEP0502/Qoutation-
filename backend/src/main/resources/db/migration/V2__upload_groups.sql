-- Photos uploaded together as the pages of ONE quotation share a group key.
-- When every photo in the group has been read, their quotations are joined into one.
ALTER TABLE uploaded_documents
    ADD COLUMN group_key    VARCHAR(64),
    ADD COLUMN group_order  INTEGER,
    ADD COLUMN group_size   INTEGER,
    ADD COLUMN group_merged BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX ix_documents_group ON uploaded_documents (group_key) WHERE group_key IS NOT NULL;
