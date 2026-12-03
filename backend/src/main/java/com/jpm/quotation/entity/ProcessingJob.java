package com.jpm.quotation.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity @Table(name = "processing_jobs") @Getter @Setter
public class ProcessingJob {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @ManyToOne(fetch = FetchType.EAGER, optional = false) @JoinColumn(name = "document_id") private UploadedDocument document;
    @Column(name = "idempotency_key") private String idempotencyKey;
    private String status = "QUEUED";
    @Column(name = "total_pages") private int totalPages;
    @Column(name = "processed_pages") private int processedPages;
    @Column(name = "failed_pages") private int failedPages;
    private int attempts;
    private String error;
    @Column(name = "created_at", insertable = false, updatable = false) private Instant createdAt;
    @Column(name = "updated_at") private Instant updatedAt = Instant.now();
}
