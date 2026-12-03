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
import java.util.List;
import java.util.Map;

@Service
public class QuotationService {

    public record ItemDto(Long id, Integer lineNo, String itemName, String modelNumber, String brand, String capacity,
                          String specifications, String description, BigDecimal quantity, String unit, BigDecimal unitRate, BigDecimal amount) {}

    public record QuotationDto(Long id, String status, long version, Long categoryId, String categoryName, Long bookId, String bookNumber,
                               String bookName, Long documentId, String documentName, Long pageId, Integer pageNumber, Integer endPageNumber, Integer year,
                               Long supplierId, String supplierName, String supplierAddress, String supplierPhone, String supplierEmail, String supplierGstin,
                               String quotationNo, LocalDate quotationDate, LocalDate validityDate, String referenceNo, String aiSummary,
                               BigDecimal basicAmount, BigDecimal discount, BigDecimal gstPercent, BigDecimal gstAmount, BigDecimal transportCharges,
                               BigDecimal installationCharges, BigDecimal otherCharges, BigDecimal grandTotal,
                               String paymentTerms, String deliveryPeriod, String warranty, String installationDetails, String otherConditions,
                               Map<String, Object> fieldMeta, List<ItemDto> items, Instant updatedAt) {}

    /** Editable fields. Supplier is edited by name (a supplier row is found or created). */
    public record UpdateRequest(long version, String supplierName, String supplierAddress, String supplierPhone, String supplierEmail, String supplierGstin,
                                String quotationNo, LocalDate quotationDate, LocalDate validityDate, String referenceNo,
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
    public Page<QuotationDto> list(String status, Long bookId, Long categoryId, Pageable p) {
        return repo.list(status, bookId, categoryId, p).map(QuotationService::toDto);
    }

    @Transactional(readOnly = true)
    public QuotationDto get(Long id) { return toDto(load(id)); }

    @Transactional(readOnly = true)
    public List<QuotationDto> getMany(java.util.Collection<Long> ids) { return repo.findByIdIn(ids).stream().map(QuotationService::toDto).toList(); }

    private Quotation load(Long id) { return repo.findById(id).filter(Quotation::isActive).orElseThrow(() -> ApiException.notFound("Quotation")); }

    @Transactional
    public QuotationDto update(Long id, UpdateRequest r, boolean asDraft) {
        Quotation q = load(id);
        if (q.getVersion() != r.version()) throw ApiException.conflict("This quotation was changed by someone else. Reload and try again.");
        String before = json(toDto(q));

        q.setQuotationNo(blank(r.quotationNo())); q.setQuotationDate(r.quotationDate()); q.setValidityDate(r.validityDate());
        q.setReferenceNo(blank(r.referenceNo()));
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
            Supplier s = suppliers.findByNameNorm(norm).orElseGet(() -> { Supplier n = new Supplier(); n.setName(sn); n.setNameNorm(norm); return n; });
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
                q.getQuotationNo(), q.getQuotationDate(), q.getValidityDate(), q.getReferenceNo(), q.getAiSummary(),
                q.getBasicAmount(), q.getDiscount(), q.getGstPercent(), q.getGstAmount(), q.getTransportCharges(), q.getInstallationCharges(),
                q.getOtherCharges(), q.getGrandTotal(), q.getPaymentTerms(), q.getDeliveryPeriod(), q.getWarranty(), q.getInstallationDetails(),
                q.getOtherConditions(), q.getFieldMeta(), items, q.getUpdatedAt());
    }
}
