package com.jpm.quotation.controller;

import com.jpm.quotation.entity.QuotationBook;
import com.jpm.quotation.service.CatalogService;
import com.jpm.quotation.service.CatalogService.CategoryView;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class CatalogController {
    public record CategoryRequest(@NotBlank @Size(max = 120) String name, @Size(max = 500) String description, String status) {}
    public record BookRequest(@NotNull Long categoryId, @NotBlank @Size(max = 40) String bookNumber, @NotBlank @Size(max = 200) String name,
                              @Size(max = 500) String description, Integer totalPages, @Size(max = 500) String remarks, String status) {}
    public record BookView(Long id, Long categoryId, String categoryName, String bookNumber, String name, String description,
                           Integer totalPages, String status, String remarks, java.time.Instant createdAt,
                           long quotationCount, long otherCount) {}

    private final CatalogService svc;

    public CatalogController(CatalogService svc) { this.svc = svc; }

    static BookView view(QuotationBook b, long[] n) {
        return new BookView(b.getId(), b.getCategory().getId(), b.getCategory().getName(), b.getBookNumber(), b.getName(),
                b.getDescription(), b.getTotalPages(), b.getStatus(), b.getRemarks(), b.getCreatedAt(), n[0], n[1]);
    }

    private BookView view(QuotationBook b) {
        return view(b, svc.bookCounts(List.of(b.getId())).getOrDefault(b.getId(), new long[]{0, 0}));
    }

    @GetMapping("/categories")
    public List<CategoryView> categories(@RequestParam(required = false) String q) { return svc.listCategories(q); }

    @PostMapping("/categories") @ResponseStatus(HttpStatus.CREATED) @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public CategoryView createCategory(@Valid @RequestBody CategoryRequest r) {
        var c = svc.createCategory(r.name(), r.description());
        return new CategoryView(c.getId(), c.getName(), c.getDescription(), c.getStatus(), 0, 0);
    }

    @PutMapping("/categories/{id}") @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public CategoryView updateCategory(@PathVariable Long id, @Valid @RequestBody CategoryRequest r) {
        var c = svc.updateCategory(id, r.name(), r.description(), r.status());
        return svc.listCategories(null).stream().filter(x -> x.id().equals(c.getId())).findFirst().orElseThrow();
    }

    @DeleteMapping("/categories/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) @PreAuthorize("hasRole('ADMIN')")
    public void deleteCategory(@PathVariable Long id) { svc.deleteCategory(id); }

    @GetMapping("/books")
    public Page<BookView> books(@RequestParam(required = false) Long categoryId, @RequestParam(required = false) String q, Pageable p) {
        Page<QuotationBook> page = svc.listBooks(categoryId, q, p);
        Map<Long, long[]> counts = svc.bookCounts(page.getContent().stream().map(QuotationBook::getId).toList());
        return page.map(b -> view(b, counts.getOrDefault(b.getId(), new long[]{0, 0})));
    }

    @GetMapping("/books/{id}")
    public BookView book(@PathVariable Long id) { return view(svc.getBook(id)); }

    @PostMapping("/books") @ResponseStatus(HttpStatus.CREATED) @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public BookView createBook(@Valid @RequestBody BookRequest r) {
        return view(svc.createBook(r.categoryId(), r.bookNumber(), r.name(), r.description(), r.totalPages(), r.remarks()));
    }

    @PutMapping("/books/{id}") @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public BookView updateBook(@PathVariable Long id, @Valid @RequestBody BookRequest r) {
        return view(svc.updateBook(id, r.bookNumber(), r.name(), r.description(), r.totalPages(), r.remarks(), r.status()));
    }

    @DeleteMapping("/books/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public void archiveBook(@PathVariable Long id) { svc.archiveBook(id); }
}
