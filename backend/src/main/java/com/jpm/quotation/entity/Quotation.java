package com.jpm.quotation.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Entity @Table(name = "quotations") @Getter @Setter
public class Quotation extends Auditable {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "page_id") private DocumentPage page;
    @Column(name = "end_page_number") private Integer endPageNumber;
    @ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "book_id") private QuotationBook book;
    @ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "category_id") private Category category;
    @ManyToOne(fetch = FetchType.LAZY) @JoinColumn(name = "supplier_id") private Supplier supplier;

    @Column(name = "quotation_no") private String quotationNo;
    @Column(name = "quotation_date") private LocalDate quotationDate;
    @Column(name = "validity_date") private LocalDate validityDate;
    @Column(name = "reference_no") private String referenceNo;
    @Column(name = "ai_summary") private String aiSummary;
    /** QUOTATION, INVOICE, PROFORMA, ESTIMATE or OTHER: bills are kept alongside quotations. */
    @Column(name = "doc_type", nullable = false) private String docType = "QUOTATION";

    @Column(name = "basic_amount") private BigDecimal basicAmount;
    private BigDecimal discount;
    @Column(name = "gst_percent") private BigDecimal gstPercent;
    @Column(name = "gst_amount") private BigDecimal gstAmount;
    @Column(name = "transport_charges") private BigDecimal transportCharges;
    @Column(name = "installation_charges") private BigDecimal installationCharges;
    @Column(name = "other_charges") private BigDecimal otherCharges;
    @Column(name = "grand_total") private BigDecimal grandTotal;

    @Column(name = "payment_terms") private String paymentTerms;
    @Column(name = "delivery_period") private String deliveryPeriod;
    private String warranty;
    @Column(name = "installation_details") private String installationDetails;
    @Column(name = "other_conditions") private String otherConditions;

    private String status = "DRAFT";
    @JdbcTypeCode(SqlTypes.JSON) @Column(name = "field_meta", columnDefinition = "jsonb")
    private Map<String, Object> fieldMeta = new HashMap<>();
    private boolean active = true;
    @Column(name = "search_text") private String searchText = "";
    @Version private long version;

    @OneToMany(mappedBy = "quotation", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("lineNo")
    private List<QuotationItem> items = new ArrayList<>();
}
