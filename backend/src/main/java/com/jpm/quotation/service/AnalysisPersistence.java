package com.jpm.quotation.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jpm.quotation.entity.*;
import com.jpm.quotation.exception.ApiException;
import com.jpm.quotation.integration.AiDtos.ExtractedQuotation;
import com.jpm.quotation.integration.AiDtos.FieldValue;
import com.jpm.quotation.integration.AiDtos.PageAnalysis;
import com.jpm.quotation.integration.FileStorage;
import com.jpm.quotation.repository.Repos.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.util.Base64;
import java.util.List;
import java.util.Map;

/** Turns a validated AI page analysis into draft records. Spring Boot is the only writer to the database. */
@Service
public class AnalysisPersistence {
    private final PageRepository pages;
    private final QuotationRepository quotations;
    private final SupplierRepository suppliers;
    private final QuotationDraftBuilder builder;
    private final SearchIndexer indexer;
    private final FileStorage storage;
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public AnalysisPersistence(PageRepository pages, QuotationRepository quotations, SupplierRepository suppliers,
                               QuotationDraftBuilder builder, SearchIndexer indexer, FileStorage storage, JdbcTemplate jdbc, ObjectMapper mapper) {
        this.pages = pages; this.quotations = quotations; this.suppliers = suppliers; this.builder = builder;
        this.indexer = indexer; this.storage = storage; this.jdbc = jdbc; this.mapper = mapper;
    }

    @Transactional
    public void recordSuccess(Long pageId, Long jobId, PageAnalysis a) {
        DocumentPage page = pages.findById(pageId).orElseThrow(() -> ApiException.notFound("Page"));
        validate(a, page);
        UploadedDocument doc = page.getDocument();

        if (a.imageBase64() != null && !a.imageBase64().isBlank()) {
            String ext = "png".equalsIgnoreCase(a.imageFormat()) ? ".png" : ".jpg";
            String key = "pages/" + doc.getId() + "/" + page.getPageNumber() + ext;
            try {
                storage.put(key, Base64.getDecoder().decode(a.imageBase64()));
            } catch (IOException | IllegalArgumentException e) {
                throw new IllegalStateException("Could not store page image: " + e.getMessage(), e);
            }
            page.setImageKey(key);
        }
        page.setOcrText(a.ocrText());
        page.setError(null);

        // keep a trace of the raw structured response (without the image payload)
        try {
            var raw = mapper.valueToTree(new PageAnalysis(a.pageNumber(), a.blank(), a.rotationApplied(), null, null, a.ocrText(),
                    a.ocrEngine(), a.model(), a.warnings(), a.quotations()));
            jdbc.update("insert into ai_analyses(page_id, job_id, model, status, raw_response) values (?,?,?, 'SUCCESS', ?::jsonb)",
                    pageId, jobId, a.model(), mapper.writeValueAsString(raw));
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }

        // a retry replaces unverified drafts of this page; verified records are never touched
        quotations.deleteByPageIdAndStatusIn(pageId, List.of("DRAFT", "NEEDS_REVIEW", "REJECTED"));
        quotations.flush();

        if (a.blank() || a.quotations() == null || a.quotations().isEmpty()) {
            page.setStatus(a.blank() ? "BLANK" : "EXTRACTED");
            // tell the person why nothing was saved (the AI's own reason when it gave one) instead of failing silently
            if (!a.blank()) {
                var why = a.warnings() == null ? List.<String>of() : a.warnings().stream().filter(w -> w != null && !w.isBlank() && !w.startsWith("deskewed")).toList();
                page.setError(trunc("No quotation or bill was found on this page" + (why.isEmpty() ? "." : ": " + String.join(" ", why))));
            }
            return;
        }
        for (ExtractedQuotation x : a.quotations()) {
            if (x.continuedFromPrevious() && mergeIntoPrevious(page, x)) continue;
            Quotation q = new Quotation();
            q.setPage(page);
            q.setBook(doc.getBook());
            q.setCategory(doc.getBook().getCategory());
            q.setCreatedBy("ai-pipeline"); q.setUpdatedBy("ai-pipeline");
            builder.fill(q, x);
            q.setSupplier(upsertSupplier(x.fields()));
            indexer.reindex(q);
            quotations.save(q);
        }
        page.setStatus("EXTRACTED");
    }

    @Transactional
    public void recordFailure(Long pageId, Long jobId, String error) {
        DocumentPage page = pages.findById(pageId).orElseThrow(() -> ApiException.notFound("Page"));
        page.setStatus("FAILED");
        page.setError(trunc(error));
        jdbc.update("insert into ai_analyses(page_id, job_id, status, error) values (?,?, 'FAILED', ?)", pageId, jobId, trunc(error));
    }

    /** A quotation that continues from the previous page is merged into that page's last quotation. */
    private boolean mergeIntoPrevious(DocumentPage page, ExtractedQuotation x) {
        if (page.getPageNumber() <= 1) return false;
        var prevPage = pages.findByDocumentIdAndPageNumber(page.getDocument().getId(), page.getPageNumber() - 1);
        if (prevPage.isEmpty()) return false;
        List<Quotation> prev = quotations.findByPageIdAndActiveTrueAndStatusNotOrderById(prevPage.get().getId(), "VERIFIED");
        if (prev.isEmpty()) return false;
        Quotation target = prev.get(prev.size() - 1);
        Quotation tmp = new Quotation();
        builder.fill(tmp, x);
        for (QuotationItem it : tmp.getItems()) {
            it.setQuotation(target);
            it.setLineNo(target.getItems().size() + 1);
            target.getItems().add(it);
        }
        if (target.getGrandTotal() == null) target.setGrandTotal(tmp.getGrandTotal());
        if (target.getPaymentTerms() == null) target.setPaymentTerms(tmp.getPaymentTerms());
        if (target.getDeliveryPeriod() == null) target.setDeliveryPeriod(tmp.getDeliveryPeriod());
        if (target.getWarranty() == null) target.setWarranty(tmp.getWarranty());
        target.setEndPageNumber(page.getPageNumber());
        target.setStatus("NEEDS_REVIEW"); // a merged multi-page quotation always needs a human look
        indexer.reindex(target);
        return true;
    }

    private Supplier upsertSupplier(Map<String, FieldValue> f) {
        String name = QuotationDraftBuilder.text(f, "supplier_name");
        if (name == null) return null;
        String norm = TextNormalizer.normalize(name);
        // Photos are read in parallel, so two pages can bring the same new supplier at once: let the database settle it.
        jdbc.update("insert into suppliers(name, name_norm) values (?, ?) on conflict (name_norm) do nothing", name, norm);
        Supplier s = suppliers.findByNameNorm(norm).orElseThrow();
        if (s.getAddress() == null) s.setAddress(QuotationDraftBuilder.text(f, "supplier_address"));
        if (s.getPhone() == null) s.setPhone(QuotationDraftBuilder.text(f, "supplier_phone"));
        if (s.getEmail() == null) s.setEmail(QuotationDraftBuilder.text(f, "supplier_email"));
        if (s.getGstin() == null) s.setGstin(QuotationDraftBuilder.text(f, "supplier_gstin"));
        return suppliers.save(s);
    }

    /** Reject malformed AI responses instead of silently accepting them. */
    static void validate(PageAnalysis a, DocumentPage page) {
        if (a == null) throw new IllegalStateException("Empty response from AI service");
        if (a.pageNumber() != page.getPageNumber())
            throw new IllegalStateException("AI service returned page " + a.pageNumber() + " for page " + page.getPageNumber());
        if (a.quotations() != null) {
            for (ExtractedQuotation q : a.quotations()) {
                if (q.fields() == null) throw new IllegalStateException("Quotation without fields in AI response");
            }
        }
    }

    private static String trunc(String s) { return s == null ? null : s.length() > 900 ? s.substring(0, 900) : s; }
}
