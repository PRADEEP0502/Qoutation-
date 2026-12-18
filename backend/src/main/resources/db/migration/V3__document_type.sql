-- A saved record can be a quotation or a bill: invoices, proforma invoices and estimates are kept too.
ALTER TABLE quotations ADD COLUMN doc_type VARCHAR(20) NOT NULL DEFAULT 'QUOTATION';
ALTER TABLE quotations ADD CONSTRAINT ck_quotations_doc_type CHECK (doc_type IN ('QUOTATION', 'INVOICE', 'PROFORMA', 'ESTIMATE', 'OTHER'));
