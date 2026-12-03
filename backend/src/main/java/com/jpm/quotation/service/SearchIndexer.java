package com.jpm.quotation.service;

import com.jpm.quotation.entity.Quotation;
import com.jpm.quotation.entity.QuotationItem;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/** Builds the normalised search_text stored on each quotation (indexed by PostgreSQL FTS and pg_trgm). */
@Component
public class SearchIndexer {
    public void reindex(Quotation q) { q.setSearchText(build(q)); }

    String build(Quotation q) {
        List<String> parts = new ArrayList<>();
        if (q.getSupplier() != null) parts.add(q.getSupplier().getName());
        add(parts, q.getQuotationNo()); add(parts, q.getReferenceNo());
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
