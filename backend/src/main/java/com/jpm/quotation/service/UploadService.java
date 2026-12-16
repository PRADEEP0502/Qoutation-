package com.jpm.quotation.service;

import com.jpm.quotation.config.AppProperties;
import com.jpm.quotation.entity.ProcessingJob;
import com.jpm.quotation.entity.QuotationBook;
import com.jpm.quotation.entity.UploadedDocument;
import com.jpm.quotation.exception.ApiException;
import com.jpm.quotation.integration.FileStorage;
import com.jpm.quotation.repository.Repos.BookRepository;
import com.jpm.quotation.repository.Repos.DocumentRepository;
import com.jpm.quotation.repository.Repos.JobRepository;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;

@Service
public class UploadService {
    public record JobCreated(Long documentId, Long jobId, String status) {}
    public record JobQueued(Long jobId) {}

    private final BookRepository books;
    private final DocumentRepository docs;
    private final JobRepository jobs;
    private final FileStorage storage;
    private final AppProperties props;
    private final ApplicationEventPublisher events;
    private final AuditService audit;

    public UploadService(BookRepository books, DocumentRepository docs, JobRepository jobs, FileStorage storage,
                         AppProperties props, ApplicationEventPublisher events, AuditService audit) {
        this.books = books; this.docs = docs; this.jobs = jobs; this.storage = storage; this.props = props;
        this.events = events; this.audit = audit;
    }

    /** Validates, stores the ORIGINAL file, creates a processing job; processing starts after commit. */
    @Transactional
    public JobCreated upload(Long bookId, MultipartFile file, String source) throws IOException {
        QuotationBook book = bookFor(bookId);
        Checked c = check(bookId, file);
        return store(book, file, c, source, null, null, null);
    }

    public static final int MAX_GROUP = 10;

    /**
     * Uploads 2–10 photos that are the pages of ONE quotation, in page order. Each photo is read on its own, and once
     * all of them have been read their quotations are joined into one (see {@link GroupMerger}).
     * Nothing is saved unless every photo is accepted.
     */
    @Transactional
    public List<JobCreated> uploadGroup(Long bookId, List<MultipartFile> files, String source) throws IOException {
        QuotationBook book = bookFor(bookId);
        if (files == null || files.size() < 2) throw ApiException.bad("Choose at least two photos to join into one quotation.");
        if (files.size() > MAX_GROUP) throw ApiException.bad("At most " + MAX_GROUP + " photos can be joined into one quotation.");
        List<Checked> checked = new java.util.ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (int i = 0; i < files.size(); i++) {
            Checked c = check(bookId, files.get(i));
            if (!"IMAGE".equals(c.kind())) throw ApiException.bad("Only photos (JPG or PNG) can be joined into one quotation. Upload PDFs on their own.");
            if (!seen.add(c.sha())) throw ApiException.bad("Photo " + (i + 1) + " is the same picture as an earlier one.");
            checked.add(c);
        }
        String key = java.util.UUID.randomUUID().toString();
        List<JobCreated> out = new java.util.ArrayList<>();
        for (int i = 0; i < files.size(); i++) out.add(store(book, files.get(i), checked.get(i), source, key, i + 1, files.size()));
        return out;
    }

    private record Checked(byte[] bytes, String kind, String contentType, String sha) {}

    private QuotationBook bookFor(Long bookId) {
        QuotationBook book = books.findById(bookId).orElseThrow(() -> ApiException.notFound("Book"));
        if ("ARCHIVED".equals(book.getStatus())) throw ApiException.bad("Book is archived.");
        return book;
    }

    private Checked check(Long bookId, MultipartFile file) throws IOException {
        if (file == null || file.isEmpty()) throw ApiException.bad("No file received.");
        if (file.getSize() > props.upload().maxBytes()) throw new ApiException(org.springframework.http.HttpStatus.PAYLOAD_TOO_LARGE, "File is too large.");

        byte[] bytes = file.getBytes();
        String kind = detectKind(bytes);                       // by content, not by the client-supplied type
        String contentType = switch (kind) { case "PDF" -> "application/pdf"; default -> sniffImage(bytes); };
        if (!props.upload().allowedTypes().contains(contentType)) throw ApiException.bad("Unsupported file type.");

        String sha = HexFormat.of().formatHex(sha256(bytes));
        var dup = docs.findByBookIdAndSha256(bookId, sha);
        if (dup.isPresent()) {
            throw ApiException.conflict("This file (" + safeName(file.getOriginalFilename()) + ") was already uploaded to this book (document #" + dup.get().getId() + ").");
        }
        return new Checked(bytes, kind, contentType, sha);
    }

    private JobCreated store(QuotationBook book, MultipartFile file, Checked c, String source, String groupKey, Integer order, Integer size) throws IOException {
        byte[] bytes = c.bytes(); String kind = c.kind(), contentType = c.contentType(), sha = c.sha();
        UploadedDocument d = new UploadedDocument();
        d.setGroupKey(groupKey); d.setGroupOrder(order); d.setGroupSize(size);
        d.setBook(book);
        d.setOriginalFilename(safeName(file.getOriginalFilename()));
        d.setContentType(contentType);
        d.setSizeBytes(bytes.length);
        d.setSha256(sha);
        d.setKind(kind);
        d.setSource("CAMERA".equalsIgnoreCase(source) ? "CAMERA" : "BULK");
        d.setUploadedBy(AuditService.currentUser());
        d.setStorageKey("originals/" + book.getId() + "/" + sha + (kind.equals("PDF") ? ".pdf" : contentType.endsWith("png") ? ".png" : ".jpg"));
        storage.put(d.getStorageKey(), bytes);
        d = docs.save(d);

        ProcessingJob job = new ProcessingJob();
        job.setDocument(d);
        job.setIdempotencyKey("doc-" + d.getId() + "-initial");
        job = jobs.save(job);
        audit.log("UPLOAD", "document", d.getId(), d.getOriginalFilename() + (groupKey == null ? "" : " (photo " + order + " of " + size + ", one quotation)"));
        events.publishEvent(new JobQueued(job.getId()));
        return new JobCreated(d.getId(), job.getId(), job.getStatus());
    }

    static String detectKind(byte[] b) {
        if (b.length > 4 && b[0] == '%' && b[1] == 'P' && b[2] == 'D' && b[3] == 'F') return "PDF";
        if (sniffImage(b) != null) return "IMAGE";
        throw ApiException.bad("Unsupported file. Upload a PDF, JPG or PNG.");
    }

    static String sniffImage(byte[] b) {
        if (b.length > 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) return "image/jpeg";
        if (b.length > 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
        return null;
    }

    static String safeName(String n) {
        if (n == null || n.isBlank()) return "upload";
        String base = n.replace('\\', '/');
        base = base.substring(base.lastIndexOf('/') + 1).replaceAll("[^A-Za-z0-9._ -]", "_");
        return base.length() > 200 ? base.substring(base.length() - 200) : base.toLowerCase(Locale.ROOT).isEmpty() ? "upload" : base;
    }

    private static byte[] sha256(byte[] b) {
        try { return MessageDigest.getInstance("SHA-256").digest(b); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
}
