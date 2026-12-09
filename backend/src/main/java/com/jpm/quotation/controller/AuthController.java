package com.jpm.quotation.controller;

import com.jpm.quotation.exception.ApiException;
import com.jpm.quotation.repository.Repos.UserRepository;
import com.jpm.quotation.service.AuditService;
import com.jpm.quotation.security.JwtService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    public record LoginRequest(@NotBlank String username, @NotBlank String password) {}
    public record PasswordChange(@NotBlank String currentPassword, @NotBlank String newPassword) {}

    private final AuthenticationManager authManager;
    private final JwtService jwt;
    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final AuditService audit;

    public AuthController(AuthenticationManager authManager, JwtService jwt, UserRepository users, PasswordEncoder encoder, AuditService audit) {
        this.authManager = authManager; this.jwt = jwt; this.users = users; this.encoder = encoder; this.audit = audit;
    }

    /** Lets a signed-in person change their own password; the current password must be given again. */
    @PostMapping("/password")
    @Transactional
    public Map<String, String> changePassword(@Valid @RequestBody PasswordChange req, Authentication a) {
        var u = users.findByUsernameIgnoreCase(a.getName()).orElseThrow();
        if (!encoder.matches(req.currentPassword(), u.getPasswordHash()))
            throw ApiException.bad("The current password is not correct.");
        String pw = req.newPassword();
        if (pw.length() < 10) throw ApiException.bad("The new password must be at least 10 characters.");
        if (pw.equals(req.currentPassword())) throw ApiException.bad("The new password must be different from the current one.");
        if (pw.toLowerCase().contains(u.getUsername().toLowerCase())) throw ApiException.bad("The new password must not contain the username.");
        u.setPasswordHash(encoder.encode(pw));
        users.save(u);
        audit.log("PASSWORD_CHANGE", "user", u.getId(), null);
        return Map.of("status", "ok");
    }

    @PostMapping("/login")
    public Map<String, Object> login(@Valid @RequestBody LoginRequest req) {
        Authentication a = authManager.authenticate(new UsernamePasswordAuthenticationToken(req.username(), req.password()));
        List<String> roles = a.getAuthorities().stream().map(GrantedAuthority::getAuthority).map(r -> r.substring(5)).toList();
        return Map.of("token", jwt.issue(a.getName(), roles), "username", a.getName(), "roles", roles);
    }

    /** Tokens are stateless; the client discards its token. Endpoint exists for a uniform API. */
    @PostMapping("/logout")
    public Map<String, String> logout() { return Map.of("status", "ok"); }

    @GetMapping("/me")
    public Map<String, Object> me(Authentication a) {
        var u = users.findByUsernameIgnoreCase(a.getName()).orElseThrow();
        return Map.of("username", u.getUsername(), "fullName", u.getFullName(),
                "roles", u.getRoles().stream().map(r -> r.getName()).toList());
    }
}
