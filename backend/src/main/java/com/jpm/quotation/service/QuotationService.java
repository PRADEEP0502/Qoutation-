package com.jpm.quotation.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jpm.quotation.entity.Quotation;
import com.jpm.quotation.entity.QuotationItem;
import com.jpm.quotation.entity.Supplier;
import com.jpm.quotation.exception.ApiException;
import com.jpm.quotation.repository.Repos.QuotationRepository;
import com.jpm.quotation.repository.Repos.SupplierRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class QuotationService {

    public record ItemDto(Long id, Integer lineNo, String itemName, String modelNumber, String brand, String capacity,
                          String specifications, String description, BigDecimal quantity, String unit, BigDecimal unitRate, BigDecimal amount) {}

    public record QuotationDto(Long id, String status, long version, Long categoryId, String categoryName, Long bookId, String bookNumber,
                               String bookName, Long documentId, String documentName, Long pageId, Integer pageNumber, Integer endPageNumber, Integer year,
                               Long supplierId, String supplierName, String supplierAddress, String supplierPhone, String supplierEmail, String supplierGstin,
                               String docType, String quotationNo, LocalDate quotationDate, LocalDate validityDate, String referenceNo, String aiSummary,
                               BigDecimal basicAmount, BigDecimal discount, BigDecimal gstPercent, BigDecimal gstAmount, BigDecimal transportCharges,
                               BigDecimal installationCharges, BigDecimal otherCharges, BigDecimal grandTotal,
                               String paymentTerms, String deliveryPeriod, String warranty, String installationDetails, String otherConditions,
                               Map<String, Object> fieldMeta, List<ItemDto> items, Instant updatedAt) {}

    /** Editable fields. Supplier is edited by name (a supplier row is found or created). */
    public record UpdateRequest(long version, String supplierName, String supplierAddress, String supplierPhone, String supplierEmail, String supplierGstin,
                                String docType, String quotationNo, LocalDate quotationDate, LocalDate validityDate, String referenceNo,
                                BigDecimal basicAmount, BigDecimal discount, BigDecimal gstPercent, BigDecimal gstAmount, BigDecimal transportCharges,
                                BigDecimal installationCharges, BigDecimal otherCharges, BigDecimal grandTotal,
                                String paymentTerms, String deliveryPeriod, String warranty, String installationDetails, String otherConditions,
                                List<ItemDto> items) {}

    private final QuotationRepository repo;
    private final SupplierRepository suppliers;
    private final SearchIndexer indexer;
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final AuditService audit;

    public QuotationService(QuotationRepository repo, SupplierRepository suppliers, SearchIndexer indexer, JdbcTemplate jdbc,
                            ObjectMapper mapper, AuditService audit) {
        this.repo = repo; this.suppliers = suppliers; this.indexer = indexer; this.jdbc = jdbc; this.mapper = mapper; this.audit = audit;
    }

    @Transactional(readOnly = true)
    public Page<QuotationDto> list(String status, Long bookId, Long categoryId, Long supplierId, Pageable p) {
        // A fixed order (oldest first) unless the caller asks for one, so pages never shuffle between requests.
        if (p.getSort().isUnsorted())
            p = org.springframework.data.domain.PageRequest.of(p.getPageNumber(), p.getPageSize(), org.springframework.data.domain.Sort.by("id"));
        return repo.list(status, bookId, categoryId, supplierId, p).map(QuotationService::toDto);
    }

    @Transactional(readOnly = true)
    public QuotationDto get(Long id) { return toDto(load(id)); }

    @Transactional(readOnly = true)
    public List<QuotationDto> getMany(java.util.Collection<Long> ids) { return repo.findByIdIn(ids).stream().map(QuotationService::toDto).toList(); }

    private Quotation load(Long id) { return repo.findWithLinksById(id).filter(Quotation::isActive).orElseThrow(() -> ApiException.notFound("Quotation")); }

    @Transactional
    public QuotationDto update(Long id, UpdateRequest r, boolean asDraft) {
        Quotation q = load(id);
        if (q.getVersion() != r.version()) throw ApiException.conflict("This quotation was changed by someone else. Reload and try again.");
        String before = json(toDto(q));

        q.setQuotationNo(blank(r.quotationNo())); q.setQuotationDate(r.quotationDate()); q.setValidityDate(r.validityDate());
        q.setReferenceNo(blank(r.referenceNo()));
        if (r.docType() != null) q.setDocType(QuotationDraftBuilder.docType(r.docType()));
        q.setBasicAmount(nonNeg(r.basicAmount(), "basicAmount")); q.setDiscount(nonNeg(r.discount(), "discount"));
        q.setGstPercent(nonNeg(r.gstPercent(), "gstPercent")); q.setGstAmount(nonNeg(r.gstAmount(), "gstAmount"));
        q.setTransportCharges(nonNeg(r.transportCharges(), "transportCharges")); q.setInstallationCharges(nonNeg(r.installationCharges(), "installationCharges"));
        q.setOtherCharges(nonNeg(r.otherCharges(), "otherCharges")); q.setGrandTotal(nonNeg(r.grandTotal(), "grandTotal"));
        q.setPaymentTerms(blank(r.paymentTerms())); q.setDeliveryPeriod(blank(r.deliveryPeriod())); q.setWarranty(blank(r.warranty()));
        q.setInstallationDetails(blank(r.installationDetails())); q.setOtherConditions(blank(r.otherConditions()));

        String sn = blank(r.supplierName());
        if (sn == null) q.setSupplier(null);
        else {
            String norm = TextNormalizer.normalize(sn);
            jdbc.update("insert into suppliers(name, name_norm) values (?, ?) on conflict (name_norm) do nothing", sn, norm);
            Supplier s = suppliers.findByNameNorm(norm).orElseThrow();
            s.setAddress(blank(r.supplierAddress())); s.setPhone(blank(r.supplierPhone())); s.setEmail(blank(r.supplierEmail())); s.setGstin(blank(r.supplierGstin()));
            q.setSupplier(suppliers.save(s));
        }

        q.getItems().clear();
        int line = 1;
        if (r.items() != null) for (ItemDto d : r.items()) {
            QuotationItem it = new QuotationItem();
            it.setQuotation(q); it.setLineNo(line++);
            it.setItemName(blank(d.itemName())); it.setModelNumber(blank(d.modelNumber())); it.setBrand(blank(d.brand()));
            it.setCapacity(blank(d.capacity())); it.setSpecifications(blank(d.specifications())); it.setDescription(blank(d.description()));
            it.setQuantity(nonNeg(d.quantity(), "quantity")); it.setUnit(blank(d.unit()));
            it.setUnitRate(nonNeg(d.unitRate(), "unitRate")); it.setAmount(nonNeg(d.amount(), "amount"));
            q.getItems().add(it);
        }
        q.setUpdatedBy(AuditService.currentUser());
        q.getFieldMeta().put("_edited_by_user", true);
        if ("VERIFIED".equals(q.getStatus())) q.setStatus("NEEDS_REVIEW"); // edits to an approved record must be re-approved
        indexer.reindex(q);
        repo.saveAndFlush(q);
        history(q, "EDIT", before);
        verification(q, asDraft ? "SAVED_DRAFT" : "EDITED", null);
        return toDto(q);
    }

    @Transactional
    public QuotationDto approve(Long id, String note) {
        Quotation q = load(id);
        if (q.getItems().isEmpty() || q.getItems().stream().allMatch(i -> i.getItemName() == null))
            throw ApiException.bad("Add at least one machine / material name before approving.");
        if (q.getGrandTotal() == null && q.getBasicAmount() == null)
            throw ApiException.bad("Enter the quoted amount before approving.");
        String before = json(toDto(q));
        q.setStatus("VERIFIED");
        q.setUpdatedBy(AuditService.currentUser());
        repo.saveAndFlush(q);
        history(q, "APPROVE", before);
        verification(q, "APPROVED", note);
        audit.log("APPROVE", "quotation", id, null);
        return toDto(q);
    }

    @Transactional
    public QuotationDto reject(Long id, String note) {
        Quotation q = load(id);
        String before = json(toDto(q));
        q.setStatus("REJECTED");
        q.setUpdatedBy(AuditService.currentUser());
        repo.saveAndFlush(q);
        history(q, "REJECT", before);
        verification(q, "REJECTED", note);
        return toDto(q);
    }

    /**
     * Removes a quotation from every list, search, comparison, rate chart, report and assistant answer. Nothing is erased:
     * the record, its page image and its history stay, so it can be put back with {@link #restore}.
     */
    @Transactional
    public void delete(Long id, String reason) {
        Quotation q = load(id);
        String before = json(toDto(q));
        q.setActive(false);
        q.setUpdatedBy(AuditService.currentUser());
        repo.saveAndFlush(q);
        String note = reason == null || reason.isBlank() ? null : reason.strip();
        if (note != null && note.length() > 500) note = note.substring(0, 500);
        history(q, "DELETE", before);
        verification(q, "DELETED", note);
        audit.log("DELETE", "quotation", id, note);
    }

    @Transactional
    public QuotationDto restore(Long id) {
        Quotation q = repo.findById(id).orElseThrow(() -> ApiException.notFound("Quotation"));
        if (q.isActive()) throw ApiException.bad("This quotation is not deleted.");
        String before = json(toDto(q));
        q.setActive(true);
        q.setUpdatedBy(AuditService.currentUser());
        repo.saveAndFlush(q);
        history(q, "RESTORE", before);
        verification(q, "RESTORED", null);
        audit.log("RESTORE", "quotation", id, null);
        return toDto(q);
    }

    /** Deleted quotations, newest deletion first, with who deleted them and why. */
    public List<Map<String, Object>> deleted() {
        return jdbc.queryForList("select q.id, q.doc_type as \"docType\", q.status, s.name as \"supplierName\", q.quotation_no as \"quotationNo\", "
                + "q.quotation_date as \"quotationDate\", q.grand_total as \"grandTotal\", b.book_number as \"bookNumber\", p.page_number as \"pageNumber\", "
                + "v.performed_by as \"deletedBy\", v.performed_at as \"deletedAt\", v.note as reason "
                + "from quotations q left join suppliers s on s.id = q.supplier_id join quotation_books b on b.id = q.book_id "
                + "join document_pages p on p.id = q.page_id "
                + "left join lateral (select performed_by, performed_at, note from verification_logs l where l.quotation_id = q.id "
                + "and l.action = 'DELETED' order by l.id desc limit 1) v on true "
                + "where not q.active order by v.performed_at desc nulls last, q.id desc limit 200");
    }

    /**
     * Joins a quotation that was saved twice (typically the pages of one quotation photographed as separate uploads).
     * The source's items are appended after the target's, empty fields of the target are filled from the source,
     * and the larger grand total is kept (a later page carries the full total, an earlier one only a page subtotal).
     * The source is rejected with a note, never deleted, and the merged record must be approved again by a person.
     */
    @Transactional
    public QuotationDto merge(Long targetId, Long sourceId, long targetVersion) {
        if (targetId.equals(sourceId)) throw ApiException.bad("Choose a different quotation to merge.");
        Quotation t = load(targetId), s = load(sourceId);
        if ("REJECTED".equals(t.getStatus()) || "REJECTED".equals(s.getStatus())) throw ApiException.bad("Rejected quotations cannot be merged.");
        if (t.getVersion() != targetVersion) throw ApiException.conflict("This quotation was changed by someone else. Reload and try again.");
        join(t, s, "Merged quotation #" + s.getId() + " (" + s.getPage().getDocument().getOriginalFilename() + ") into this one.");
        return toDto(t);
    }

    /**
     * Appends quotation {@code s} to {@code t}: items are added, empty fields filled, and the page is linked; {@code s} is
     * kept as rejected with a note. No permission or version checks: callers do those.
     */
    void join(Quotation t, Quotation s, String note) {
        String beforeT = json(toDto(t)), beforeS = json(toDto(s));

        int line = t.getItems().size() + 1;
        for (QuotationItem from : s.getItems()) {
            QuotationItem it = new QuotationItem();
            it.setQuotation(t); it.setLineNo(line++);
            it.setItemName(from.getItemName()); it.setModelNumber(from.getModelNumber()); it.setBrand(from.getBrand());
            it.setCapacity(from.getCapacity()); it.setSpecifications(from.getSpecifications()); it.setDescription(from.getDescription());
            it.setQuantity(from.getQuantity()); it.setUnit(from.getUnit()); it.setUnitRate(from.getUnitRate()); it.setAmount(from.getAmount());
            t.getItems().add(it);
        }
        if (t.getSupplier() == null) t.setSupplier(s.getSupplier());
        if (t.getQuotationNo() == null) t.setQuotationNo(s.getQuotationNo());
        if (t.getQuotationDate() == null) t.setQuotationDate(s.getQuotationDate());
        if (t.getValidityDate() == null) t.setValidityDate(s.getValidityDate());
        if (t.getReferenceNo() == null) t.setReferenceNo(s.getReferenceNo());
        if (t.getBasicAmount() == null) t.setBasicAmount(s.getBasicAmount());
        if (t.getDiscount() == null) t.setDiscount(s.getDiscount());
        if (t.getGstPercent() == null) t.setGstPercent(s.getGstPercent());
        if (t.getGstAmount() == null) t.setGstAmount(s.getGstAmount());
        if (t.getTransportCharges() == null) t.setTransportCharges(s.getTransportCharges());
        if (t.getInstallationCharges() == null) t.setInstallationCharges(s.getInstallationCharges());
        if (t.getOtherCharges() == null) t.setOtherCharges(s.getOtherCharges());
        if (t.getGrandTotal() == null || (s.getGrandTotal() != null && s.getGrandTotal().compareTo(t.getGrandTotal()) > 0)) t.setGrandTotal(s.getGrandTotal());
        if (t.getPaymentTerms() == null) t.setPaymentTerms(s.getPaymentTerms());
        if (t.getDeliveryPeriod() == null) t.setDeliveryPeriod(s.getDeliveryPeriod());
        if (t.getWarranty() == null) t.setWarranty(s.getWarranty());
        if (t.getInstallationDetails() == null) t.setInstallationDetails(s.getInstallationDetails());
        if (t.getOtherConditions() == null) t.setOtherConditions(s.getOtherConditions());

        // Remember every page that now belongs to this quotation, so all of them can be opened from the review screen.
        // A page is listed once, and never when it is this quotation's own page (two quotations can share one page).
        List<Map<String, String>> pages = new ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>(List.of(String.valueOf(t.getPage().getId())));
        List<Map<String, String>> incoming = new ArrayList<>(mergedPages(t));
        incoming.add(pageRef(s));
        incoming.addAll(mergedPages(s));
        for (Map<String, String> p : incoming) if (seen.add(p.get("pageId"))) pages.add(p);
        // Text values only: numbers can come back from the JSON column as a different Java type, which makes Hibernate
        // see the record as changed again at commit and bump the version twice (the next save would then report a conflict).
        t.getFieldMeta().put("_merged_pages", pages);
        t.getFieldMeta().put("_edited_by_user", true);
        t.setStatus("NEEDS_REVIEW");
        t.setUpdatedBy(AuditService.currentUser());
        indexer.reindex(t);
        s.setStatus("REJECTED");
        s.setUpdatedBy(AuditService.currentUser());
        repo.flush(); // one flush for both records, so the version returned below is the one saved

        history(t, "MERGE", beforeT);
        verification(t, "MERGED", note);
        history(s, "MERGE", beforeS);
        verification(s, "REJECTED", "Merged into quotation #" + t.getId() + ".");
        audit.log("MERGE", "quotation", t.getId(), "merged #" + s.getId());
    }

    private static List<Map<String, String>> mergedPages(Quotation q) {
        List<Map<String, String>> out = new ArrayList<>();
        if (q.getFieldMeta().get("_merged_pages") instanceof List<?> l)
            for (Object o : l) if (o instanceof Map<?, ?> m) {
                Map<String, String> copy = new LinkedHashMap<>();
                m.forEach((k, v) -> copy.put(String.valueOf(k), v == null ? null : String.valueOf(v)));
                out.add(copy);
            }
        return out;
    }

    private static Map<String, String> pageRef(Quotation q) {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("pageId", String.valueOf(q.getPage().getId()));
        m.put("pageNumber", String.valueOf(q.getPage().getPageNumber()));
        m.put("documentName", q.getPage().getDocument().getOriginalFilename());
        m.put("quotationId", String.valueOf(q.getId()));
        return m;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> verificationLog(Long id) {
        return jdbc.queryForList("select action, performed_by, note, performed_at from verification_logs where quotation_id=? order by id desc", id);
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> history(Long id) {
        return jdbc.queryForList("select change_type, changed_by, changed_at from quotation_history where quotation_id=? order by id desc", id);
    }

    // ---------- helpers ----------
    private void history(Quotation q, String type, String beforeJson) {
        jdbc.update("insert into quotation_history(quotation_id, changed_by, change_type, before_json, after_json) values (?,?,?,?::jsonb,?::jsonb)",
                q.getId(), AuditService.currentUser(), type, beforeJson, json(toDto(q)));
    }

    private void verification(Quotation q, String action, String note) {
        jdbc.update("insert into verification_logs(quotation_id, action, performed_by, note) values (?,?,?,?)",
                q.getId(), action, AuditService.currentUser(), note);
    }

    private String json(Object o) {
        try { return mapper.writeValueAsString(o); } catch (JsonProcessingException e) { throw new IllegalStateException(e); }
    }

    private static String blank(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    private static BigDecimal nonNeg(BigDecimal v, String field) {
        if (v != null && v.signum() < 0) throw ApiException.bad(field + " cannot be negative.");
        return v;
    }

    public static QuotationDto toDto(Quotation q) {
        var s = q.getSupplier();
        var doc = q.getPage().getDocument();
        var items = q.getItems().stream().map(i -> new ItemDto(i.getId(), i.getLineNo(), i.getItemName(), i.getModelNumber(), i.getBrand(),
                i.getCapacity(), i.getSpecifications(), i.getDescription(), i.getQuantity(), i.getUnit(), i.getUnitRate(), i.getAmount())).toList();
        return new QuotationDto(q.getId(), q.getStatus(), q.getVersion(), q.getCategory().getId(), q.getCategory().getName(),
                q.getBook().getId(), q.getBook().getBookNumber(), q.getBook().getName(), doc.getId(), doc.getOriginalFilename(),
                q.getPage().getId(), q.getPage().getPageNumber(), q.getEndPageNumber(),
                q.getQuotationDate() == null ? null : q.getQuotationDate().getYear(),
                s == null ? null : s.getId(), s == null ? null : s.getName(), s == null ? null : s.getAddress(), s == null ? null : s.getPhone(),
                s == null ? null : s.getEmail(), s == null ? null : s.getGstin(),
                q.getDocType(), q.getQuotationNo(), q.getQuotationDate(), q.getValidityDate(), q.getReferenceNo(), q.getAiSummary(),
                q.getBasicAmount(), q.getDiscount(), q.getGstPercent(), q.getGstAmount(), q.getTransportCharges(), q.getInstallationCharges(),
                q.getOtherCharges(), q.getGrandTotal(), q.getPaymentTerms(), q.getDeliveryPeriod(), q.getWarranty(), q.getInstallationDetails(),
                q.getOtherConditions(), q.getFieldMeta(), items, q.getUpdatedAt());
    }
}
