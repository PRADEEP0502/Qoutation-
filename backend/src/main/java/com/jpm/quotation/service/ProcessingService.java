package com.jpm.quotation.service;

import com.jpm.quotation.entity.DocumentPage;
import com.jpm.quotation.entity.ProcessingJob;
import com.jpm.quotation.entity.UploadedDocument;
import com.jpm.quotation.exception.ApiException;
import com.jpm.quotation.integration.AiDtos.PageAnalysis;
import com.jpm.quotation.integration.AiGateway;
import com.jpm.quotation.integration.FileStorage;
import com.jpm.quotation.repository.Repos.DocumentRepository;
import com.jpm.quotation.repository.Repos.JobRepository;
import com.jpm.quotation.repository.Repos.PageRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.task.TaskExecutor;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Instant;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Background pipeline: Spring Boot drives the workflow, the Python service analyses one page at a time.
 * Page-level status makes failed pages individually retryable.
 */
@Service
public class ProcessingService {
    private static final Logger log = LoggerFactory.getLogger(ProcessingService.class);

    private final JobRepository jobs;
    private final DocumentRepository docs;
    private final PageRepository pages;
    private final AiGateway ai;
    private final FileStorage storage;
    private final AnalysisPersistence persistence;
    private final ConcurrentHashMap<Long, Boolean> running = new ConcurrentHashMap<>();
    private final TaskExecutor executor;
    @org.springframework.beans.factory.annotation.Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;
    @org.springframework.beans.factory.annotation.Autowired private GroupMerger groups;
    /** Hard ceiling on pages sent to Claude per rolling 24 hours (0 = unlimited). Protects against runaway cost. */
    @org.springframework.beans.factory.annotation.Value("${app.ai.max-pages-per-day:300}") private int maxPagesPerDay;

    public ProcessingService(JobRepository jobs, DocumentRepository docs, PageRepository pages, AiGateway ai,
                             FileStorage storage, AnalysisPersistence persistence, @org.springframework.beans.factory.annotation.Qualifier("applicationTaskExecutor") TaskExecutor executor) {
        this.executor = executor;
        this.jobs = jobs; this.docs = docs; this.pages = pages; this.ai = ai; this.storage = storage; this.persistence = persistence;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onQueued(UploadService.JobQueued e) { submit(e.jobId()); }

    /** Runs on a pool thread, outside any transaction of the caller. */
    private void submit(Long jobId) { executor.execute(() -> runJob(jobId)); }

    /** After a restart, resume jobs that were interrupted. */
    @EventListener(ApplicationReadyEvent.class)
    public void recover() {
        for (ProcessingJob j : jobs.findByStatusIn(List.of("QUEUED", "RUNNING"))) {
            log.info("Recovering processing job {}", j.getId());
            submit(j.getId());
        }
    }

    void runJob(Long jobId) {
        if (running.putIfAbsent(jobId, true) != null) return; // already running in this instance
        try {
            execute(jobId);
        } catch (Exception e) {
            log.error("Job {} failed", jobId, e);
            jobs.findById(jobId).ifPresent(j -> { j.setStatus("FAILED"); j.setError(trunc(e.getMessage())); j.setUpdatedAt(Instant.now()); jobs.save(j); });
        } finally {
            running.remove(jobId);
        }
    }

    private void execute(Long jobId) throws Exception {
        ProcessingJob job = jobs.findById(jobId).orElseThrow();
        UploadedDocument doc = job.getDocument();
        job.setStatus("RUNNING"); job.setAttempts(job.getAttempts() + 1); job.setError(null); job.setUpdatedAt(Instant.now());
        jobs.save(job);

        byte[] bytes = storage.get(doc.getStorageKey());
        if (doc.getPageCount() == null) {
            var info = ai.inspect(bytes, doc.getOriginalFilename(), doc.getContentType());
            if (info == null || info.pageCount() < 1) throw new IllegalStateException("AI service could not read any pages");
            registerPages(doc.getId(), info.pageCount());
        }
        UploadedDocument fresh = docs.findById(doc.getId()).orElseThrow();
        job.setTotalPages(fresh.getPageCount());

        for (DocumentPage p : pages.findByDocumentIdOrderByPageNumber(doc.getId())) {
            if (List.of("EXTRACTED", "BLANK").contains(p.getStatus())) continue;
            analyseOne(p.getId(), jobId, bytes, doc);
        }

        var all = pages.findByDocumentIdOrderByPageNumber(doc.getId());
        int failed = (int) all.stream().filter(p -> "FAILED".equals(p.getStatus())).count();
        job.setProcessedPages(all.size() - failed);
        job.setFailedPages(failed);
        job.setStatus(failed == 0 ? "COMPLETED" : failed == all.size() ? "FAILED" : "PARTIAL");
        job.setUpdatedAt(Instant.now());
        jobs.save(job);
        UploadedDocument d2 = docs.findById(doc.getId()).orElseThrow();
        d2.setStatus(job.getStatus());
        docs.save(d2);
        joinGroup(doc.getId());
    }

    /** A photo that is one page of a multi-photo quotation: join the group once every photo is read. Never fails the job. */
    private void joinGroup(Long docId) {
        try { groups.afterDocumentProcessed(docId); }
        catch (Exception e) { log.error("Could not join the photos of document {} into one quotation", docId, e); }
    }

    @Transactional
    public void registerPages(Long docId, int count) {
        UploadedDocument d = docs.findById(docId).orElseThrow();
        d.setPageCount(count);
        docs.save(d);
        for (int n = 1; n <= count; n++) {
            if (pages.findByDocumentIdAndPageNumber(docId, n).isPresent()) continue;
            DocumentPage p = new DocumentPage();
            p.setDocument(d); p.setPageNumber(n);
            pages.save(p);
        }
    }

    private void analyseOne(Long pageId, Long jobId, byte[] bytes, UploadedDocument doc) {
        DocumentPage p = pages.findById(pageId).orElseThrow();
        p.setStatus("PROCESSING"); p.setAttempts(p.getAttempts() + 1);
        pages.save(p);
        try {
            if (maxPagesPerDay > 0) {
                Long used = jdbc.queryForObject("select count(*) from ai_analyses where created_at > now() - interval '24 hours'", Long.class);
                if (used != null && used >= maxPagesPerDay)
                    throw new IllegalStateException("Daily AI limit reached (" + maxPagesPerDay + " pages per 24 hours). Retry later or raise AI_MAX_PAGES_PER_DAY.");
            }
            PageAnalysis a = ai.analyzePage(bytes, doc.getOriginalFilename(), doc.getContentType(), p.getPageNumber());
            persistence.recordSuccess(pageId, jobId, a);
        } catch (Exception e) {
            log.warn("Page {} of document {} failed: {}", p.getPageNumber(), doc.getId(), e.getMessage());
            persistence.recordFailure(pageId, jobId, e.getMessage());
        }
    }

    /**
     * Retry one failed page (or re-run analysis of any page). A photo that is one page of a multi-photo quotation is
     * re-read together with the other photos of that quotation, and they are joined again, so the pages stay together.
     */
    @Async
    public void retryPage(Long pageId) {
        try {
            DocumentPage p = pages.findById(pageId).orElseThrow(() -> ApiException.notFound("Page"));
            UploadedDocument doc = docs.findById(p.getDocument().getId()).orElseThrow();
            if (doc.getGroupKey() == null) {
                reread(doc, List.of(p));
            } else {
                jdbc.update("update uploaded_documents set group_merged = false where group_key = ?", doc.getGroupKey());
                for (UploadedDocument d : docs.findByGroupKeyOrderByGroupOrder(doc.getGroupKey()))
                    reread(d, pages.findByDocumentIdOrderByPageNumber(d.getId()));
            }
            joinGroup(doc.getId());
        } catch (Exception e) {
            log.error("Retry of page {} failed", pageId, e);
        }
    }

    private void reread(UploadedDocument doc, List<DocumentPage> which) throws java.io.IOException {
        Long jobId = jobs.findFirstByDocumentIdOrderByIdDesc(doc.getId()).map(ProcessingJob::getId).orElse(null);
        byte[] bytes = storage.get(doc.getStorageKey());
        for (DocumentPage p : which) analyseOne(p.getId(), jobId, bytes, doc);
        jobs.findFirstByDocumentIdOrderByIdDesc(doc.getId()).ifPresent(j -> {
            var all = pages.findByDocumentIdOrderByPageNumber(doc.getId());
            int failed = (int) all.stream().filter(x -> "FAILED".equals(x.getStatus())).count();
            j.setFailedPages(failed); j.setProcessedPages(all.size() - failed);
            j.setStatus(failed == 0 ? "COMPLETED" : "PARTIAL"); j.setUpdatedAt(Instant.now());
            jobs.save(j);
            UploadedDocument d2 = docs.findById(doc.getId()).orElseThrow();
            d2.setStatus(j.getStatus());
            docs.save(d2);
        });
    }

    /** Re-run a whole failed or partial job (resumes pages that are not yet extracted). */
    public void retryJob(Long jobId) {
        ProcessingJob j = jobs.findById(jobId).orElseThrow(() -> ApiException.notFound("Job"));
        if ("RUNNING".equals(j.getStatus()) && running.containsKey(jobId)) throw ApiException.conflict("Job is already running.");
        submit(jobId);
    }

    private static String trunc(String s) { return s == null ? null : s.length() > 900 ? s.substring(0, 900) : s; }
}
