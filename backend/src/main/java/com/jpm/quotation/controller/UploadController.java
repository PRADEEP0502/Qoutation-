package com.jpm.quotation.controller;

import com.jpm.quotation.entity.DocumentPage;
import com.jpm.quotation.entity.ProcessingJob;
import com.jpm.quotation.entity.UploadedDocument;
import com.jpm.quotation.exception.ApiException;
import com.jpm.quotation.integration.FileStorage;
import com.jpm.quotation.repository.Repos.DocumentRepository;
import com.jpm.quotation.repository.Repos.JobRepository;
import com.jpm.quotation.repository.Repos.PageRepository;
import com.jpm.quotation.service.ProcessingService;
import com.jpm.quotation.service.UploadService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class UploadController {
    private final UploadService uploads;
    private final ProcessingService processing;
    private final DocumentRepository docs;
    private final PageRepository pages;
    private final JobRepository jobs;
    private final FileStorage storage;

    public UploadController(UploadService uploads, ProcessingService processing, DocumentRepository docs, PageRepository pages,
                            JobRepository jobs, FileStorage storage) {
        this.uploads = uploads; this.processing = processing; this.docs = docs; this.pages = pages; this.jobs = jobs; this.storage = storage;
    }

    /** Upload one PDF or image into a book. source = BULK (scanned notebook) or CAMERA (phone photo). */
    @PostMapping(value = "/uploads", consumes = MediaType.MULTIPART_FORM_DATA_VALUE) @ResponseStatus(HttpStatus.ACCEPTED)
    public UploadService.JobCreated upload(@RequestParam Long bookId, @RequestParam(defaultValue = "BULK") String source,
                                           @RequestPart("file") MultipartFile file) throws IOException {
        return uploads.upload(bookId, file, source);
    }

    /** Upload 2–10 photos that are the pages of ONE quotation, in page order; they are joined into one quotation after reading. */
    @PostMapping(value = "/uploads/group", consumes = MediaType.MULTIPART_FORM_DATA_VALUE) @ResponseStatus(HttpStatus.ACCEPTED)
    public List<UploadService.JobCreated> uploadGroup(@RequestParam Long bookId, @RequestParam(defaultValue = "BULK") String source,
                                                      @RequestPart("files") List<MultipartFile> files) throws IOException {
        return uploads.uploadGroup(bookId, files, source);
    }

    // ----- documents -----
    @GetMapping("/documents")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> documents(@RequestParam Long bookId) {
        return docs.findByBookIdOrderByIdDesc(bookId).stream().map(UploadController::docView).toList();
    }

    @GetMapping("/documents/{id}")
    @Transactional(readOnly = true)
    public Map<String, Object> document(@PathVariable Long id) {
        return docView(docs.findById(id).orElseThrow(() -> ApiException.notFound("Document")));
    }

    @GetMapping("/documents/{id}/pages")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> pages(@PathVariable Long id) {
        return pages.findByDocumentIdOrderByPageNumber(id).stream().map(p -> Map.<String, Object>of(
                "id", p.getId(), "pageNumber", p.getPageNumber(), "status", p.getStatus(), "attempts", p.getAttempts(),
                "error", p.getError() == null ? "" : p.getError(), "hasImage", p.getImageKey() != null)).toList();
    }

    /** The original uploaded file (PDF or image). download=true forces a download. */
    @GetMapping("/documents/{id}/file")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> file(@PathVariable Long id, @RequestParam(defaultValue = "false") boolean download) throws IOException {
        UploadedDocument d = docs.findById(id).orElseThrow(() -> ApiException.notFound("Document"));
        return serve(storage.get(d.getStorageKey()), d.getContentType(), d.getOriginalFilename(), download);
    }

    /** The processed image of a page. For single-image uploads the original image is returned if no processed copy exists. */
    @GetMapping("/documents/pages/{pageId}/image")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> pageImage(@PathVariable Long pageId, @RequestParam(defaultValue = "false") boolean download) throws IOException {
        DocumentPage p = pages.findById(pageId).orElseThrow(() -> ApiException.notFound("Page"));
        if (p.getImageKey() != null && storage.exists(p.getImageKey())) {
            boolean png = p.getImageKey().endsWith(".png"); // pages processed before the JPEG change stay readable
            return serve(storage.get(p.getImageKey()), png ? "image/png" : "image/jpeg", "page-" + p.getPageNumber() + (png ? ".png" : ".jpg"), download);
        }
        UploadedDocument d = p.getDocument();
        if ("IMAGE".equals(d.getKind())) return serve(storage.get(d.getStorageKey()), d.getContentType(), d.getOriginalFilename(), download);
        throw ApiException.notFound("Page image");
    }

    // ----- processing -----
    @GetMapping("/processing/documents/{documentId}")
    @Transactional(readOnly = true)
    public Map<String, Object> documentProcessing(@PathVariable Long documentId) {
        var job = jobs.findFirstByDocumentIdOrderByIdDesc(documentId).orElseThrow(() -> ApiException.notFound("Job"));
        return Map.of("job", jobView(job), "pages", pages(documentId));
    }

    @GetMapping("/processing/jobs/{id}")
    public Map<String, Object> job(@PathVariable Long id) { return jobView(jobs.findById(id).orElseThrow(() -> ApiException.notFound("Job"))); }

    @PostMapping("/processing/jobs/{id}/retry") @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, String> retryJob(@PathVariable Long id) { processing.retryJob(id); return Map.of("status", "queued"); }

    @PostMapping("/processing/pages/{pageId}/retry") @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, String> retryPage(@PathVariable Long pageId) { processing.retryPage(pageId); return Map.of("status", "queued"); }

    // ----- helpers -----
    private static Map<String, Object> docView(UploadedDocument d) {
        return Map.of("id", d.getId(), "bookId", d.getBook().getId(), "filename", d.getOriginalFilename(), "kind", d.getKind(),
                "source", d.getSource(), "sizeBytes", d.getSizeBytes(), "pageCount", d.getPageCount() == null ? 0 : d.getPageCount(),
                "status", d.getStatus(), "uploadedAt", String.valueOf(d.getCreatedAt()));
    }

    private static Map<String, Object> jobView(ProcessingJob j) {
        return Map.of("id", j.getId(), "documentId", j.getDocument().getId(), "status", j.getStatus(), "totalPages", j.getTotalPages(),
                "processedPages", j.getProcessedPages(), "failedPages", j.getFailedPages(), "attempts", j.getAttempts(),
                "error", j.getError() == null ? "" : j.getError());
    }

    private static ResponseEntity<byte[]> serve(byte[] data, String type, String name, boolean download) {
        String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(type))
                .header(HttpHeaders.CONTENT_DISPOSITION, (download ? "attachment" : "inline") + "; filename=\"" + safe + "\"")
                .header("X-Content-Type-Options", "nosniff").header(HttpHeaders.CACHE_CONTROL, "private, max-age=300").body(data);
    }
}
