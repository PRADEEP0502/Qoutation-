package com.jpm.quotation.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Entity @Table(name = "quotation_books") @Getter @Setter
public class QuotationBook extends Auditable {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @ManyToOne(fetch = FetchType.EAGER, optional = false) @JoinColumn(name = "category_id") private Category category;
    @Column(name = "book_number") private String bookNumber;
    private String name;
    private String description;
    @Column(name = "total_pages") private Integer totalPages;
    private String status = "ACTIVE";
    private String remarks;
}
