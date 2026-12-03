package com.jpm.quotation.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Entity @Table(name = "document_pages") @Getter @Setter
public class DocumentPage {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "document_id") private UploadedDocument document;
    @Column(name = "page_number") private int pageNumber;
    @Column(name = "image_key") private String imageKey;
    private String status = "PENDING";
    private String error;
    @Column(name = "ocr_text") private String ocrText;
    private int attempts;
}
