package com.jpm.quotation.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity @Table(name = "uploaded_documents") @Getter @Setter
public class UploadedDocument {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "book_id") private QuotationBook book;
    @Column(name = "original_filename") private String originalFilename;
    @Column(name = "content_type") private String contentType;
    @Column(name = "size_bytes") private long sizeBytes;
    private String sha256;
    @Column(name = "storage_key") private String storageKey;
    private String kind;     // PDF | IMAGE
    private String source;   // BULK | CAMERA
    @Column(name = "page_count") private Integer pageCount;
    private String status = "UPLOADED";
    @Column(name = "uploaded_by") private String uploadedBy;
    /** Photos uploaded together as the pages of one quotation share this key; null for ordinary uploads. */
    @Column(name = "group_key") private String groupKey;
    @Column(name = "group_order") private Integer groupOrder;
    @Column(name = "group_size") private Integer groupSize;
    @Column(name = "group_merged") private boolean groupMerged;
    @Column(name = "created_at", insertable = false, updatable = false) private Instant createdAt;
}
