package com.jpm.quotation.service;

import com.jpm.quotation.entity.Quotation;
import com.jpm.quotation.entity.QuotationItem;
import com.jpm.quotation.repository.Repos.QuotationRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/** Builds the normalised search_text stored on each quotation (indexed by PostgreSQL FTS and pg_trgm). */
@Component
public class SearchIndexer {
    private final QuotationRepository repo;
    private final JdbcTemplate jdbc;

    public SearchIndexer(QuotationRepository repo, JdbcTemplate jdbc) { this.repo = repo; this.jdbc = jdbc; }

    public void reindex(Quotation q) { q.setSearchText(build(q)); }

    /**
     * Rebuilds the search text of every quotation in a renamed category or notebook, so the new name is found.
     * Written with SQL so the quotations' versions do not change (nobody editing one gets a false conflict).
     */
    public int refreshCatalog(Long categoryId, Long bookId) {
        int n = 0;
        for (Quotation q : repo.inCatalog(categoryId, bookId)) {
            String text = build(q);
            if (!text.equals(q.getSearchText())) n += jdbc.update("update quotations set search_text = ? where id = ?", text, q.getId());
        }
        return n;
    }

    String build(Quotation q) {
        List<String> parts = new ArrayList<>();
        if (q.getSupplier() != null) parts.add(q.getSupplier().getName());
        add(parts, q.getQuotationNo()); add(parts, q.getReferenceNo());
        if (q.getDocType() != null && !"QUOTATION".equals(q.getDocType())) parts.add(q.getDocType().equals("INVOICE") ? "invoice bill" : q.getDocType().toLowerCase());
        for (QuotationItem i : q.getItems()) {
            add(parts, i.getItemName()); add(parts, i.getModelNumber()); add(parts, i.getBrand()); add(parts, i.getCapacity());
            add(parts, i.getSpecifications()); add(parts, i.getDescription());
        }
        if (q.getCategory() != null) add(parts, q.getCategory().getName());
        if (q.getBook() != null) { add(parts, q.getBook().getName()); add(parts, q.getBook().getBookNumber()); }
        if (q.getQuotationDate() != null) parts.add(String.valueOf(q.getQuotationDate().getYear()));
        add(parts, q.getPaymentTerms()); add(parts, q.getDeliveryPeriod()); add(parts, q.getWarranty());
        return TextNormalizer.normalize(String.join(" ", parts));
    }

    private static void add(List<String> l, String s) { if (s != null && !s.isBlank()) l.add(s); }
}
