package com.jpm.quotation.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;

@Entity @Table(name = "quotation_items") @Getter @Setter
public class QuotationItem {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "quotation_id") private Quotation quotation;
    @Column(name = "line_no") private int lineNo = 1;
    @Column(name = "item_name") private String itemName;
    @Column(name = "model_number") private String modelNumber;
    private String brand;
    private String capacity;
    private String specifications;
    private String description;
    private BigDecimal quantity;
    private String unit;
    @Column(name = "unit_rate") private BigDecimal unitRate;
    private BigDecimal amount;
}
